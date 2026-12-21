# CSS Music Visualizer

Drop a song and watch it move. Try it [here](https://sujyothk.github.io/css_music_visualizer/).

- **Seven visuals:** Bars, Ring, Wave, Terrain, Warp, Kaleido (a WebGL shader) and Blocks (HTML and CSS 3D transforms, no canvas)
- **Any sound:** your own songs, a built-in demo track, the microphone, or another browser tab
- **Moves with the beat**, in five colour themes
- **Records** what you see and hear as a video
- **Private:** nothing is uploaded

| Key | Action |
| --- | --- |
| Space | Play or pause |
| ← → | Skip 5 seconds |
| N, P | Next or previous song |
| 1 to 7, V | Choose a visual, or go to the next one |
| C | Change colours |
| A | Switch visuals automatically |
| R | Start or stop recording |
| F | Full screen |

Tab audio and recording depend on the browser. If your device is set to reduce motion, the pulsing and fast movement are turned down.

## Code

Plain HTML, CSS and JavaScript. Nothing to install: open `index.html` in a browser.

- `audio.js`: playback, frequency bands, beat detection and the demo track
- `visuals.js`: one function per visual. To add your own, write a function and list it in `visuals`.
- `script.js`: controls, song queue and recording
