#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# Encode only the part of each recording that shows the demo in action.
preview() {
  local source=$1 slug=$2 start=$3 duration=$4 fps=$5 framing=$6 colors=$7
  ffmpeg -v error -y -ss "$start" -t "$duration" -i "static/videos/$source.mp4" \
    -filter_complex "fps=$fps,$framing:flags=lanczos,split[a][b];\
      [a]palettegen=max_colors=$colors[p];\
      [b][p]paletteuse=dither=none:diff_mode=rectangle" \
    -loop 0 "static/images/$slug-preview.gif"
}

preview steam_rec_demo_silent nextsteamgame 234 7 8 'crop=864:540:96:34,scale=480:-1' 192
preview packagepanic packagepanic 0 4.5 12 'scale=-1:272' 192
preview ebitdock_dev ebitdock 4.5 8.3 10 'scale=540:-1' 192
preview superlinked_wine_sie_demo_silent superlinked-wine 2 6 8 'crop=672:600:232:24,scale=-1:290' 128
preview maldemic_demo_silent maldemic 18 4 10 'crop=768:432:252:148,scale=420:-1' 160
preview hyperrosen_demo_silent hyperrosen 39 4 12 'crop=1024:576,scale=400:-1' 192
preview cake_walk_demo_in_gdc cakewalk 8.5 3.3 10 'scale=-1:244' 128
