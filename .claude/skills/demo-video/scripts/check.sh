#!/usr/bin/env bash
# check.sh <video.mp4>: length, streams, loudness, long silences, and a contact sheet next to the video. Look at the sheet.
set -euo pipefail
ffprobe -v error -show_entries stream=codec_type,width,height,duration -of csv "$1"
ffmpeg -hide_banner -i "$1" -af volumedetect,silencedetect=d=4:n=-45dB -vn -f null - 2>&1 | grep -E "mean_volume|max_volume|silence_duration" || true
ffmpeg -y -loglevel error -i "$1" -vf "fps=1/9,scale=640:-1,tile=4x8" -frames:v 1 "${1%.mp4}-sheet.png"
echo "${1%.mp4}-sheet.png"
