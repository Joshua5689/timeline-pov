# Privacy

A timeline shows where you live, work and spend your time. Treat it like a password.

## What stays on your computer
Your `Timeline.json`, the matched route and the finished pages. Nothing is uploaded by this project.

## What leaves it
Map tiles are downloaded from OpenFreeMap. The service can see your IP address and the rectangle of map around the drive, plus a margin. It does not receive your route, times or timeline.

The map view downloads small groups of tiles along your trips and around the places you visited, including home. From those requests the service could work out roughly which areas you travel in.

## How home is hidden
- Places your timeline marks as home are used. If none are marked, nothing is hidden and the tool says so. Use `--hide lat,lon` instead.
- A 950 m circle is cut from the start and end of the drive.
- The circle is deliberately off-centre, so its middle is not your home. The offset uses a random secret in the `private` folder. Do not share or delete that folder.

- On the map, everything inside the circle is left out, also when you only pass through. Visits there are not counted.
- The names of the districts around home are replaced with "Near home", or "Hidden area" for places you add with `--hide`.

## What is not hidden
- The rest of the route, the date and the times.
- Work, school, friends and other stops, unless you use `--hide`.
- In the 3D view, a hidden place you drive past in the middle of a trip. Only the start and end are cut there.
- On the map, how many hours you spent in each area. Your workplace is usually easy to spot. Use `--hide` for it.
- The general neighbourhood around the gap.

**Watch your own page to the end before sharing it.** Once it is online, you may not be able to take it back.

## If you contribute
Never attach a real timeline, a generated page, a GIF or a screenshot of your own drive to an issue or pull request. Use the sample instead. `.gitignore` blocks JSON, HTML, GIF and video files by default, but it is only a safety net.
