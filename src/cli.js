#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');
const { parse, latLng } = require('./timeline');
const { createGeo } = require('./geo');
const { tilesFor, download } = require('./tiles');
const { matchDrive } = require('./match');
const { makeLeg } = require('./leg');
const { buildWorld } = require('./world');
const { page } = require('./page');
const privacy = require('./privacy');

const root = path.join(__dirname, '..');
const HELP = `Timeline POV: relive a drive from your Google Timeline

  node src/cli.js demo                         build the made-up sample drive
  node src/cli.js list  <Timeline.json>        list your drives
  node src/cli.js build <Timeline.json> <n>    build drive number n (or several: 3,7,12)

Options
  --out <folder>       where pages go (default: output)
  --land <kind>        desert or green (default: green)
  --drive-left         traffic keeps left, steering wheel on the right
  --hide <lat,lon>     hide another place, for example work (repeatable)
  --show-home          do not hide the area around home
  --min-km <n>         shortest drive to list (default: 5)`;

const when = (d, t = d.start) => new Date(t + d.offset * 60000).toISOString();

async function buildDrive(drive, homes, opt) {
  const mid = drive.points[drive.points.length >> 1].ll;
  const geo = createGeo(mid[0], mid[1]);
  const tiles = tilesFor(drive.points.map((p) => p.ll));
  const cache = path.join(root, 'cache', 'tiles');
  await download(tiles, cache, console.log);
  const match = matchDrive(drive, geo, tiles, cache);
  if (!match) throw new Error('No roads found near this drive.');
  const hide = [...(opt['show-home'] ? [] : homes), ...(opt.hide || []).map((h) => latLng(h) || fail(`Bad --hide value: ${h}`))];
  const masks = hide.length ? privacy.circles(hide, geo, privacy.secret(path.join(root, 'private'))) : [];
  const leg = makeLeg(drive, match, masks);
  const world = buildWorld(leg, geo, tiles, cache, { land: opt.land, left: !!opt['drive-left'] });
  const out = path.resolve(opt.out);
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, `drive-${when(drive).slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}.html`);
  fs.writeFileSync(file, page(world));
  console.log(`  ${(world.L / 1000).toFixed(1)} km matched to real roads${leg.masked ? ', hidden places trimmed' : ''}\n  ${file}`);
}
function fail(message) {
  throw new Error(message);
}

async function main() {
  const { values: opt, positionals: [cmd, input, picks] } = parseArgs({
    allowPositionals: true,
    options: { out: { type: 'string', default: 'output' }, land: { type: 'string' }, 'drive-left': { type: 'boolean' }, hide: { type: 'string', multiple: true }, 'show-home': { type: 'boolean' }, 'min-km': { type: 'string', default: '5' }, help: { type: 'boolean' } },
  });
  if (opt.help || !['demo', 'list', 'build'].includes(cmd)) return console.log(HELP);
  if (opt.land && !['desert', 'green'].includes(opt.land)) fail('--land must be desert or green');
  const file = cmd === 'demo' ? path.join(root, 'demo', 'Timeline.sample.json') : input || fail('Give the path to your Timeline.json');
  const { drives, homes } = parse(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (cmd === 'list') {
    const min = +opt['min-km'];
    console.log('  no.  date        time          km   GPS points');
    for (const d of drives.filter((x) => x.km >= min))
      console.log(`${String(d.id).padStart(5)}  ${when(d).slice(0, 10)}  ${when(d).slice(11, 16)}-${when(d, d.end).slice(11, 16)} ${d.km.toFixed(1).padStart(7)}   ${d.gps || 'few'}`);
    return;
  }
  opt.land ||= cmd === 'demo' ? 'desert' : 'green';
  if (!homes.length && !opt['show-home'] && cmd === 'build') console.log('Note: no home was found in this file, so nothing is hidden. Use --hide <lat,lon> if needed.');
  const ids = cmd === 'demo' ? [1] : (picks || fail('Give a drive number from the list')).split(',').map(Number);
  for (const id of ids) {
    const drive = drives.find((d) => d.id === id) || fail(`There is no drive number ${id}`);
    console.log(`Building drive ${id}, ${when(drive).slice(0, 10)}`);
    await buildDrive(drive, homes, opt);
  }
}
main().catch((e) => {
  console.error(`Error: ${e.message}`);
  process.exitCode = 1;
});
