# CSS Music Visualizer

Drop a song and watch it move. Try it [here](https://sujyothk.github.io/css_music_visualizer/).

- **Eight visuals:** Bars, Ring, Wave, Terrain, Warp, Kaleido (a WebGL shader), Blocks (HTML and CSS 3D transforms, no canvas) and Outrun (a supercar driving through a sea made of music)
- **Any sound:** a queue of your own songs with their artwork, a built-in demo track, the microphone, or another browser tab
- **Moves with the beat**, in five colour themes, or one made from the album cover
- **Records** what you see and hear as a video
- **Private:** nothing is uploaded

| Key | Action |
| --- | --- |
| Space | Play or pause |
| ← → | Skip 5 seconds |
| N, P | Next or previous song |
| 1 to 8, V | Choose a visual, or go to the next one |
| C | Change colours |
| A | Switch visuals automatically |
| R | Start or stop recording |
| F | Full screen |
| Esc | Close a panel |

Tab audio and recording depend on the browser. If your device is set to reduce motion, the pulsing and fast movement are turned down.

## Code

Plain HTML, CSS and JavaScript. Nothing to install: open `index.html` in a browser.

- `audio.js`: playback, frequency bands, beat detection and the demo track
- `visuals.js`: one function per visual. To add your own, write a function and list it in `visuals`.
- `outrun.js`: the Outrun visual
- `tags.js`: reads song titles, artists and covers, and makes colours from covers
- `script.js`: controls, song queue and recording
