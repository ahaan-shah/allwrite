#!/bin/bash
# Makes the images of kitchen-sink.md (ImageMagick). They are generated, so nothing in them belongs to anybody.
cd "$(dirname "$0")/kitchen" && mkdir -p img && cd img || exit
shape() { magick -size "$1" "gradient:$2" -fill none -stroke white -strokewidth "$3" -draw "$4" -strip "${@:5}"; }
magick -size 480x270 gradient:'#5b7394'-'#92afb5' -fill '#e5c07b' -draw 'circle 380,70 380,40' -fill '#1b2229' -draw 'polygon 0,270 140,120 260,270' -draw 'polygon 160,270 320,150 480,270' -strip -colors 64 plain.png
magick plain.png -resize 640x -quality 70 photo.jpg
magick plain.png -resize 320x -quality 60 small.webp
magick -size 120x80 xc:'#b36a6e' xc:'#98c379' xc:'#6587ae' -set delay 60 -loop 0 -colors 8 moving.gif
magick -size 16x16 xc:none -fill '#e5c07b' -draw 'circle 7.5,7.5 7.5,1' -strip tiny.png
magick -size 300x200 xc:none -fill '#6587aecc' -draw 'circle 110,100 110,20' -fill '#e06c75aa' -draw 'circle 190,100 190,20' -strip transparent.png
magick -size 6000x4000 xc:'#2f3b46' -fill '#92afb5' -draw 'rectangle 0,0 5999,40' -draw 'rectangle 0,3959 5999,3999' -draw 'rectangle 0,0 40,3999' -draw 'rectangle 5959,0 5999,3999' -draw 'circle 3000,2000 3000,1000' -strip -colors 4 huge.png
magick -size 3000x60 xc:'#5d6072' -fill '#e5c07b' -draw 'rectangle 0,0 59,59' -draw 'rectangle 2940,0 2999,59' -strip -colors 4 wide.png
magick -size 80x2400 xc:'#5d6072' -fill '#e5c07b' -draw 'rectangle 0,0 79,79' -draw 'rectangle 0,2320 79,2399' -strip -colors 4 tall.png
cp tiny.png 'name with spaces (1).png'
printf 'this is not a picture' > broken.png
cat > drawing.svg <<'S'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100"><rect width="200" height="100" rx="14" fill="#5b7394"/><path d="M20 80 L70 25 L110 65 L140 40 L180 80 Z" fill="#bbcfd9"/></svg>
S
ls -l
