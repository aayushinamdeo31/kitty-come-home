# Installing and playing Kitty Come Home

You don't need to install anything to play.

## Option 1: Play in your browser (easiest)

Open **https://aayushinamdeo31.github.io/kitty-come-home/** on your phone or computer. It works in current Chrome, Safari, Firefox and Edge.

**On a phone:** open the link, then use *Share → Add to Home Screen* (iOS Safari) or *⋮ → Add to Home screen* (Android Chrome) to get a full-screen icon. Hold the phone upright. Tap once to start the music.

## Option 2: Run it on your own computer

You need Git and either Python 3 or any static file server.

```bash
git clone https://github.com/aayushinamdeo31/kitty-come-home.git
cd kitty-come-home
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

To try it on your phone, connect it to the same Wi-Fi as the computer and open `http://<your-computer's-IP>:8000`.

You can also double-click `index.html`. It works from `file://`, but images load more reliably through a server.

## Option 3: Host your own copy on GitHub Pages

1. Fork this repository (or push the files to a new public repo).
2. On GitHub go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, pick `main` and `/ (root)`, then **Save**.
4. After a minute your game is live at `https://<your-username>.github.io/<repo-name>/`.

The game is plain HTML, CSS and JavaScript with relative paths, so it needs no build step.

## Troubleshooting

- **No music:** browsers only allow sound after a tap. Tap the screen once. Check the sound button is on and your phone isn't on silent.
- **Missing pictures:** open through `http://` (a server or the Pages link) instead of `file://`.
- **Old version after an update:** hard refresh (Ctrl/Cmd+Shift+R), or clear the site data on your phone.
- **Page looks tiny on a laptop:** that's intended. The game keeps a portrait shape.
