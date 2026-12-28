# Privacy

A timeline shows where you live, work and spend your time. Treat it like a password.

## What stays on your computer
Your `Timeline.json`, the matched route and the finished pages. Nothing is uploaded by this project.

## What leaves it
Map tiles are downloaded from OpenFreeMap. The service can see your IP address and the rectangle of map around the drive, plus a margin. It does not receive your route, times or timeline.

## How home is hidden
- Places your timeline marks as home are used. If none are marked, nothing is hidden and the tool says so. Use `--hide lat,lon` instead.
- A 950 m circle is cut from the start and end of the drive.
- The circle is deliberately off-centre, so its middle is not your home. The offset uses a random secret in the `private` folder. Do not share or delete that folder.

## What is not hidden
- The rest of the route, the date and the times.
- Work, school, friends and other stops, unless you use `--hide`.
- A hidden place you drive past in the middle of a trip. Only the start and end are cut.
- The general neighbourhood around the gap.

**Watch your own page to the end before sharing it.** Once it is online, you may not be able to take it back.

## If you contribute
Never attach a real timeline, a generated page or a screenshot of your own drive to an issue or pull request. Use the sample instead. `.gitignore` blocks JSON and HTML files by default, but it is only a safety net.
