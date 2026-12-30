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

- **Chart** the whole history, or only its last year, three months or month, to see
  what is being worked on now.
- Click a star for the file's latest commits, who made them, and the files that
  change with it.
- **Did I forget a file?** takes what you are about to commit and names files that
  changed in most of the commits that touched yours. It is a hint, not a verdict: on
  two public projects it stayed quiet for about 85% of the commits, and when one file
  was taken out of a commit, its first suggestion was that file about 3 times in 10.
  `node tools/backtest.mjs ../your-project` tells you how it does on yours.
- **Who knows what** lists the people. Click one to pick out the files they made
  at least half of the commits to: the things to ask them about.
- **Replay history** runs the project from its first commit to its last.
- **Save poster** makes a 2400 × 3000 image to print or share.
- Scroll or pinch to zoom, drag to move, double-click to reset.

## What it points out

| Finding | How it is decided |
|---|---|
| Brightest star | The file changed in the most commits, lock files and lists of dependencies aside |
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
| `src/git/renames.js` | Finds files that moved, edited or not |
| `src/atlas.js` | Follows files through the history and counts shared commits |
| `src/people.js` | Joins the addresses of one person and finds the files they know |
| `src/forgotten.js` | Reads a pasted list of changes and names what usually goes with them |
| `src/period.js` | Cuts the history to a stretch of time |
| `src/details.js` | Writes what the panel says about a file or a person |
| `src/chart/layout.js` | Packs folders into the disc and settles stars inside them |
| `src/chart/draw.js` | Draws the chart, for the screen and the poster alike |

The tests build real repositories with `git`, before and after `git gc`, and
check that the reader reports exactly what `git log` does.

## Limits

- The newest 4,000 commits and the 900 busiest files are charted.
- As in Git, a file that moved is followed when at least half of it stayed the
  same. When a commit moves very many files at once, some start again as new
  stars.
- Addresses are joined into one person when they share a full name. A first name
  alone is not enough, so one person can still be listed twice.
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
