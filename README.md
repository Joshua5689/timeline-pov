# Timeline POV

**Relive your Google Timeline from above, and from the driver's seat.**

Timeline POV turns your Google Timeline into an animated map of everywhere you went, and your drives into interactive 3D journeys. You sit in the car, on the roads you really took, past buildings that are really there, with the sun where it was at that moment.

[![Animated preview: the map of a week, then the view from the car](docs/preview.gif)](docs/demo.mp4)

**[Watch the video](docs/demo.mp4)** (39 seconds)

*The video shows the included sample week. It is made up, not anyone's real trips.*

## Why

Your phone may hold years of journeys, but the export is a huge JSON file that nobody can enjoy. This project makes it something you can sit inside, keep and share. It runs on your own computer, with no account, API key or fee.

## What people can use it for

| Who | Use | Value |
|---|---|---|
| Families | Relive a road trip or holiday | A keepsake beyond photos |
| Travel creators | Route intros and screen recordings | Visuals without having filmed the drive |
| People who moved | Show the first drives in a new city | A personal story |
| Teachers and developers | Learn map matching and 3D maps | A small, complete, dependency-free example |

## Try the sample

You need [Node.js](https://nodejs.org) 20 or newer and an internet connection for the map. There is nothing else to install.

```
git clone https://github.com/Joshua5689/timeline-pov.git
cd timeline-pov
node src/cli.js demo-map
```

Open the page it creates in the `output` folder. Play the map, then choose **My drives** to get in the car. Drag to look around, change the speed, or jump along the route.

`node src/cli.js demo` builds a page with a single drive.

![A sample drive approaching Las Vegas at sunset](docs/sample-drive.jpg)

## Use your own timeline

1. **Export it.** Menu names vary by phone and version.
   - Android: Settings > Location > Location services > Timeline > Export Timeline data.
   - iPhone: Google Maps > your picture > Your Timeline > settings > Export Timeline data.
2. **List your drives.**
   ```
   node src/cli.js list path/to/Timeline.json
   ```
3. **Build what you want.** Pick drives by number or by date.
   ```
   node src/cli.js map path/to/Timeline.json                 the map of everywhere you went
   node src/cli.js map path/to/Timeline.json 2026-05-01      the map, plus the drives of a day
   node src/cli.js trip path/to/Timeline.json 3,7,12         several drives in one page, no map
   node src/cli.js build path/to/Timeline.json 12            one drive
   ```
4. **Open the page** from the `output` folder. It is one file and works offline.

On the map, **Save GIF** makes an animated GIF of the whole period on your computer.

### Options

| Option | What it does |
|---|---|
| `--land desert` | Sand, dunes and palms. The default for your own drives is `green`. |
| `--drive-left` | Traffic keeps left and the steering wheel is on the right |
| `--hide 51.5,-0.12` | Hides another place, such as work. Repeat it for more places. |
| `--show-home` | Does not hide home |
| `--out folder` | Saves pages somewhere else |
| `--min-km 20` | Lists only longer drives, and skips shorter ones when you pick a date |
| `--from`, `--to` | Limits the map to a period, for example `--from 2026-05-01` |

## What is real and what is invented

| Real | Estimated | Invented |
|---|---|---|
| Your route, matched to OpenStreetMap roads | Speed between GPS points | Other traffic |
| Road names, bridges and building outlines | Some building heights | Building colours and windows |
| Time of day and sun position | Bridge heights | Hills and dunes, most trees, clouds and the car |

## Privacy

Your timeline is read on your computer and never uploaded. Please read [docs/PRIVACY.md](docs/PRIVACY.md) before sharing a page. In short:

- The area around home is cut from the start and end of a drive by default.
- **A page still contains the rest of your route, including date, times and other stops.**
- The map service sees which map area you download, though not your route.

## Current limits

- The 3D view is for car drives only. The map also draws trains, buses, ferries and flights, as simple lines. Walks are not shown.
- Distances can differ from Google's by a few percent, because they follow the matched roads.
- Older "Location History" exports from Google Takeout are not supported.
- The iPhone layout is covered by a small made-up test, not by a real export.
- Drives crossing the 180° meridian are not supported.
- Few GPS points means a less certain route and speed.

## Ideas for later

- An airplane-window view for flights
- Photos pinned to stops, and video export of your own drives

## How it works

`timeline.js` reads the export, `tiles.js` downloads the map, `match.js` finds the roads you drove, `leg.js` cleans the timing and hides home, `world.js` builds the surroundings, and `page.js` packs everything into one file with `viewer.html`.

For the map, `map.js` matches every drive on several threads and names the areas you visited. `map-view.js` draws it and `gif.js` writes the GIF, both inside the page.

Run the tests with `npm test`. `node demo/make-demo.js` and `node demo/make-week.js` recreate the samples.

## Credits and license

Code: [MIT](LICENSE). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL), in the [OpenMapTiles](https://openmaptiles.org) layout, served by [OpenFreeMap](https://openfreemap.org). Keep the map credit visible on pages you share. 3D by [three.js](https://threejs.org) (MIT).

Not affiliated with Google.
