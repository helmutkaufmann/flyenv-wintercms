# Winter CMS Manager for FlyEnv (unofficial)

Create and manage local Winter CMS projects in [FlyEnv](https://github.com/xpf0000/FlyEnv) (macOS).
Not affiliated with the Winter CMS or FlyEnv projects. Features: [wintercms/README.md](wintercms/README.md).

## Install

In FlyEnv open Settings, Plugin Market, add this registry and install "Winter CMS Manager"
(installing plugins requires a FlyEnv license):

    https://raw.githubusercontent.com/helmutkaufmann/flyenv-wintercms/main/release/registry.json

## Build

Copy `wintercms/` to `plugins/wintercms` in a FlyEnv checkout, run `yarn install`, then
`yarn plugin:build wintercms`. A rebuild changes the checksum: upload the archive as a release
asset and update `release/registry.json` together.

License: MIT
