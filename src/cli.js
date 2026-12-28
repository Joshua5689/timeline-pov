#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');
const { parse, latLng } = require('./timeline');
const { createGeo } = require('./geo');
const { tilesFor, tilesAlong, download } = require('./tiles');
const { matchDrive } = require('./match');
const { makeLeg } = require('./leg');
const { buildWorld } = require('./world');
const { buildMap, placeFinder, namesAround, NEAR_HOME } = require('./map');
const { page } = require('./page');
const privacy = require('./privacy');

const root = path.join(__dirname, '..');
const cacheRoot = path.join(root, 'cache');
const tileDir = path.join(cacheRoot, 'tiles');
const HIDDEN_AREA = 'Hidden area';
const HELP = `Timeline POV: relive your Google Timeline in 3D and from above

  node src/cli.js demo                          a made-up drive
  node src/cli.js demo-map                      a made-up week: map plus three drives
  node src/cli.js list  <Timeline.json>         list your drives
  node src/cli.js build <Timeline.json> <picks> one page per drive
  node src/cli.js trip  <Timeline.json> <picks> several drives in one page
  node src/cli.js map   <Timeline.json> [picks] map of the whole period, plus any drives you pick

Picks are drive numbers from the list, or dates for all drives of a day: 12  3,7,12  2026-05-01,2026-05-03

Options
  --out <folder>       where pages go (default: output)
  --land <kind>        desert or green (default: green)
  --drive-left         traffic keeps left, steering wheel on the right
  --hide <lat,lon>     hide another place, for example work (repeatable)
  --show-home          do not hide the area around home
  --min-km <n>         shortest drive to list, or to include for a date (default: 5)
  --from, --to <date>  limit the map to a period, for example --from 2026-05-01`;

const localIso = (d, t = d.start) => new Date(t + d.offset * 60000).toISOString();
const day = (d) => localIso(d).slice(0, 10);
const km = (n) => `${n.toFixed(1)} km`;
function fail(message) {
  throw new Error(message);
}

// Everything that decides what stays hidden, in one place.
function privacyFor(homes, opt) {
  const shownHomes = opt['show-home'] ? [] : homes;
  const extra = (opt.hide || []).map((h) => latLng(h) || fail(`Bad --hide value: ${h}`));
  const places = [...shownHomes, ...extra];
  const key = places.length ? privacy.secret(path.join(root, 'private')) : '';
  return {
    homes: shownHomes,
    extra,
    masks: (geo) => privacy.circles(places, geo, key),
    isHidden: privacy.hider(places, key),
    isHome: privacy.hider(shownHomes, key),
    names: new Map(), // district names that would give a hidden place away
  };
}

async function buildDrive(drive, hide, opt) {
  const mid = drive.points[drive.points.length >> 1].ll;
  const geo = createGeo(mid[0], mid[1]);
  const tiles = tilesFor(drive.points.map((p) => p.ll));
  await download(tiles, tileDir, console.log);
  const match = matchDrive(drive, geo, tiles, tileDir);
  if (!match) throw new Error('No roads found near this drive.');
  const leg = makeLeg(drive, match, hide.masks(geo));
  const world = buildWorld(leg, geo, tiles, tileDir, { land: opt.land, left: !!opt['drive-left'] });
  const label = (p) => (hide.isHome(geo.unproject(p.x, p.z)) ? NEAR_HOME : HIDDEN_AREA);
  if (leg.hidesStart && world.places.length) hide.names.set(world.places[0][1], label(match.path[0]));
  if (leg.hidesEnd && world.places.length) hide.names.set(world.places.at(-1)[1], label(match.path.at(-1)));
  const time = (i) => Math.round(leg.start + leg.mk.at(i)[0] * 1000);
  const info = { t0: time(0), offset: drive.offset, km: +(world.L / 1000).toFixed(1), gps: leg.gps, hs: leg.hidesStart && label(match.path[0]), he: leg.hidesEnd && label(match.path.at(-1)) };
  console.log(`  ${km(world.L / 1000)} matched to real roads${leg.masked ? ', hidden places trimmed' : ''}`);
  return { drive, world, info };
}

async function hiddenNames(hide) {
  const places = [...hide.extra.map((ll) => [ll, HIDDEN_AREA]), ...hide.homes.map((ll) => [ll, NEAR_HOME])];
  await download([...new Map(places.flatMap(([ll]) => tilesAlong([ll])).map((t) => [t.join(), t])).values()], tileDir, console.log);
  const find = placeFinder(tileDir);
  for (const [ll, label] of places) for (const n of namesAround(find, ll)) hide.names.set(n, label);
}

function hideNames(built, hide) {
  for (const { world, info } of built) {
    for (const p of world.places) p[1] = hide.names.get(p[1]) || p[1];
    const { hs, he } = info;
    info.from = hs || world.places[0]?.[1] || 'Start';
    info.to = he || world.places.at(-1)?.[1] || 'End';
    delete info.hs;
    delete info.he;
  }
}

function choose(drives, picks, opt) {
  const chosen = [];
  for (const p of picks.split(',').map((s) => s.trim())) {
    if (/^\d{4}-\d\d-\d\d$/.test(p)) {
      const list = drives.filter((d) => day(d) === p && d.km >= +opt['min-km']);
      if (!list.length) fail(`There are no drives on ${p}`);
      chosen.push(...list);
    } else chosen.push(drives.find((d) => d.id === +p) || fail(`There is no drive ${p}`));
  }
  return [...new Set(chosen)];
}

function save(name, html, opt) {
  const out = path.resolve(opt.out);
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, name);
  fs.writeFileSync(file, html);
  console.log(`${(html.length / 1e6).toFixed(1)} MB  ${file}`);
}

async function main() {
  const { values: opt, positionals } = parseArgs({
    allowPositionals: true,
    options: { out: { type: 'string', default: 'output' }, land: { type: 'string' }, 'drive-left': { type: 'boolean' }, hide: { type: 'string', multiple: true }, 'show-home': { type: 'boolean' }, 'min-km': { type: 'string', default: '5' }, from: { type: 'string' }, to: { type: 'string' }, help: { type: 'boolean' } },
  });
  let [cmd, input, picks] = positionals;
  if (opt.help || !['demo', 'demo-map', 'list', 'build', 'trip', 'map'].includes(cmd)) return console.log(HELP);
  if (opt.land && !['desert', 'green'].includes(opt.land)) fail('--land must be desert or green');
  for (const k of ['from', 'to']) if (opt[k] && !/^\d{4}-\d\d-\d\d$/.test(opt[k])) fail(`--${k} must look like 2026-05-01`);
  if (cmd.startsWith('demo')) {
    opt.land ||= 'desert';
    input = path.join(root, 'demo', cmd === 'demo' ? 'Timeline.sample.json' : 'Timeline.week.sample.json');
    [cmd, picks] = cmd === 'demo' ? ['build', '1'] : ['map', '2026-03-15'];
  }
  opt.land ||= 'green';
  const timeline = parse(JSON.parse(fs.readFileSync(input || fail('Give the path to your Timeline.json'), 'utf8')));
  const { drives, homes } = timeline;
  if (cmd === 'list') {
    console.log('  no.  date        time          km   GPS points');
    for (const d of drives.filter((x) => x.km >= +opt['min-km']))
      console.log(`${String(d.id).padStart(5)}  ${day(d)}  ${localIso(d).slice(11, 16)}-${localIso(d, d.end).slice(11, 16)} ${d.km.toFixed(1).padStart(7)}   ${d.gps || 'few'}`);
    return;
  }
  if (!homes.length && !opt['show-home']) console.log('Note: no home was found in this file, so it is not hidden. Use --hide <lat,lon> if needed.');
  if (cmd !== 'map' && !picks) fail('Give a drive number from the list, or a date');
  const hide = privacyFor(homes, opt);
  const built = [];
  const chosen = picks ? choose(drives, picks, opt) : [];
  for (const drive of chosen) {
    console.log(`Drive ${drive.id}, ${day(drive)} ${localIso(drive).slice(11, 16)}`);
    try {
      built.push(await buildDrive(drive, hide, opt));
    } catch (e) {
      if (chosen.length === 1) throw e;
      console.log(`  skipped: ${e.message}`);
    }
  }
  if (chosen.length && !built.length) fail('None of these drives could be built.');
  await hiddenNames(hide);
  let map = null;
  if (cmd === 'map') {
    const inside = (a) => (!opt.from || day(a) >= opt.from) && (!opt.to || day(a) <= opt.to);
    map = await buildMap(
      { drives: timeline.all.filter(inside), moves: timeline.moves.filter(inside), visits: timeline.visits.filter(inside) },
      { isHidden: hide.isHidden, hideNames: hide.names, cacheRoot, log: console.log },
    );
  }
  hideNames(built, hide);
  if (cmd === 'map') save('timeline-map.html', page(built, map), opt);
  else if (cmd === 'trip') save(`trip-${day(chosen[0]).replaceAll('-', '')}.html`, page(built), opt);
  else for (const b of built) save(`drive-${localIso(b.drive).slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}.html`, page([b]), opt);
}
main().catch((e) => {
  console.error(`Error: ${e.message}`);
  process.exitCode = 1;
});
