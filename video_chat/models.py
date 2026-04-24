from django.db import models
from django.conf import settings

class Room(models.Model):
    room_id = models.CharField(max_length=255, unique=True)
    user1_session = models.CharField(max_length=255)
    user2_session = models.CharField(max_length=255, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Room {self.room_id}: {self.user1_session} vs {self.user2_session}"
