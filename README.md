# Nakshatra

Charts a Git repository as a night sky. Every file is a star, every folder a
constellation, and files that keep changing together are joined by lines.

**[Open Nakshatra](https://dhritidipta.github.io/nakshatra/)** (it starts with a sample project)

![The sample sky: labelled constellations inside a ring of commit marks](docs/sample.jpg)

## What it is for

Getting to know a codebase from its history: which files change most, who knows
them, and what is tied together. It is nice to look at, but the lines are the
point. A dashed line between two
folders means the code there is tied together in a way the folder structure
doesn't show.

## Use it

Open [the website](https://dhritidipta.github.io/nakshatra/) and choose **Open a repository**. You can also
choose the folder where you keep all your projects and pick from the list. For a
copy that works offline, download `nakshatra.html` from the
[latest release](https://github.com/Dhritidipta/nakshatra/releases/latest).

There is nothing to install, not even Git. The page reads the `.git` folder
itself, and nothing leaves your device: its security policy forbids the page to
connect to anything. Chrome and Edge are quickest, because
they read only the files they need. Other browsers list the whole folder first.

On a phone, choose **Open a zip** and give it a zip of a repository, or of a
folder with several. The `.git` folder has to be in it, so GitHub's "Download
ZIP" won't do. On a computer you can also drop a folder or a zip on the page.

- **Replay history** runs the project from its first commit to its last.
- **Save poster** makes a 2400 × 3000 image to print or share.
- Scroll or pinch to zoom, drag to move, double-click to reset, click a star for details.

## What it points out

| Finding | How it is decided |
|---|---|
| Brightest star | The file changed in the most commits |
| Bound across the sky | Files in different folders that change together, tests aside |
| One keeper | Files with five or more commits, all by one person |
| Long asleep | Files untouched for at least six months and half the project's life |
| Observing hours | When people commit, by their own clocks |

Two files are linked when they share at least three commits and those are at
least a quarter of the commits that touched either. Commits with more than 24
files are ignored, because a reformat says nothing about coupling.

## How it works

| Part | Does |
|---|---|
| `src/zip.js` | Reads zip files, one entry at a time |
| `src/git/inflate.js` | Decompresses zlib data, synchronously |
| `src/git/pack.js` | Reads packfiles: index lookup, deltas, delta chains |
| `src/git/repository.js` | Walks the history and compares trees, skipping equal ones |
| `src/atlas.js` | Follows files through renames and counts shared commits |
| `src/chart/layout.js` | Packs folders into the disc and settles stars inside them |
| `src/chart/draw.js` | Draws the chart, for the screen and the poster alike |

The tests build real repositories with `git`, before and after `git gc`, and
check that the reader reports exactly what `git log` does.

## Limits

- The newest 4,000 commits and the 900 busiest files are charted.
- Only exact renames are followed. A file moved and edited in one commit starts
  again as a new star.
- SHA-256 repositories, linked worktrees and partial clones can't be read.

## Develop

Needs Node 22 or later, and Git for the tests.

```
npm install
npm test
npm run build    # writes dist/index.html
```

## Releases

Every push to `main` runs the tests and updates the website. To release, raise the version in
`package.json` in your change. When that reaches `main`, GitHub makes the release with
its notes and download. A version that is already out is never replaced.

## Licence

MIT. The IM Fell DW Pica and Spline Sans Mono fonts are under the SIL Open Font
License; their licences are in `src/fonts/`.
