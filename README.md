# django-video-call

A pluggable, WebRTC-powered random video calling application for Django, similar to Omegle.

## Features
- **Random Matching:** Automatically pairs two waiting users.
- **WebRTC Integration:** Peer-to-peer video and audio communication.
- **Signaling Server:** Built with Django Channels and Daphne.
- **In-Browser Controls:** Mute microphone, stop video, and switch audio devices.
- **Audio Feedback Protection:** Visual audio meter to test mic without screeching noise.
- **Pluggable Architecture:** Easy to integrate into any existing Django project.

## Setup
1. Clone the repository.
2. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```
3. Run migrations:
   ```bash
   python manage.py migrate
   ```
4. Start the server:
   ```bash
   python manage.py runserver
   ```
5. Open `http://127.0.0.1:8000` in multiple tabs to test.
