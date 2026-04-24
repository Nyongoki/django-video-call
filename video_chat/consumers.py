import json
import uuid
from channels.generic.websocket import AsyncWebsocketConsumer
from channels.db import database_sync_to_async
from .models import Room

# In-memory queue for matching.
waiting_users = []

class VideoChatConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.session_id = str(uuid.uuid4())
        self.room_name = None
        await self.accept()
        
        global waiting_users
        if waiting_users:
            partner_session_id, partner_channel_name = waiting_users.pop(0)
            self.room_name = f"room_{partner_session_id}"
            
            # Create Room in DB
            await self.create_room(self.room_name, partner_session_id, self.session_id)
            
            await self.channel_layer.group_add(
                self.room_name,
                self.channel_name
            )
            
            await self.channel_layer.group_send(
                self.room_name,
                {
                    "type": "video_match",
                    "initiator": partner_session_id,
                    "peer": self.session_id,
                }
            )
        else:
            self.room_name = f"room_{self.session_id}"
            waiting_users.append((self.session_id, self.channel_name))
            await self.channel_layer.group_add(
                self.room_name,
                self.channel_name
            )
            await self.send(text_data=json.dumps({
                "type": "waiting",
                "message": "Waiting for a partner..."
            }))

    @database_sync_to_async
    def create_room(self, room_id, user1, user2):
        return Room.objects.create(room_id=room_id, user1_session=user1, user2_session=user2)

    @database_sync_to_async
    def delete_room(self, room_id):
        return Room.objects.filter(room_id=room_id).delete()

    async def disconnect(self, close_code):
        global waiting_users
        waiting_users = [u for u in waiting_users if u[0] != self.session_id]
        
        if self.room_name:
            await self.delete_room(self.room_name)
            await self.channel_layer.group_send(
                self.room_name,
                {
                    "type": "peer_disconnected",
                    "session_id": self.session_id
                }
            )
            await self.channel_layer.group_discard(
                self.room_name,
                self.channel_name
            )

    async def receive(self, text_data):
        data = json.loads(text_data)
        message_type = data.get("type")
        
        if message_type in ["offer", "answer", "candidate", "peer_status"]:
            # Relay WebRTC signaling messages to the other peer in the room
            await self.channel_layer.group_send(
                self.room_name,
                {
                    "type": "signal_message",
                    "data": data,
                    "sender": self.session_id
                }
            )

    async def video_match(self, event):
        await self.send(text_data=json.dumps({
            "type": "matched",
            "initiator": event["initiator"],
            "peer": event["peer"],
            "is_initiator": self.session_id == event["initiator"]
        }))

    async def signal_message(self, event):
        # Don't send the message back to the sender
        if self.session_id != event["sender"]:
            await self.send(text_data=json.dumps(event["data"]))

    async def peer_disconnected(self, event):
        if self.session_id != event["session_id"]:
            await self.send(text_data=json.dumps({
                "type": "peer_disconnected",
                "message": "Your partner has disconnected."
            }))
