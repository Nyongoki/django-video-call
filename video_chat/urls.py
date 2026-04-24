from django.urls import path
from . import views

app_name = 'video_chat'

urlpatterns = [
    path('', views.index, name='index'),
]
