import os
DIST = '/Users/ahmad/PixelArts/NorthD/Apple/dist'
files = [(os.path.join(DIST, '_stage/NorthD.app'), 'NorthD.app')]
symlinks = {'Applications': '/Applications'}
icon_locations = {'NorthD.app': (150, 200), 'Applications': (510, 200)}
background = os.path.join(DIST, 'icon/background.png')
icon = os.path.join(DIST, 'icon/volume.icns')
window_size = (660, 400)
icon_size = 128
size = '400M'
