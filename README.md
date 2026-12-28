# Winter CMS Manager for FlyEnv (unofficial)

Create and manage local [Winter CMS](https://wintercms.com) projects from within
[FlyEnv](https://github.com/xpf0000/FlyEnv). Not affiliated with the Winter CMS or FlyEnv projects.

**Platform: macOS only.** Windows and Linux are not supported yet.

## Before you start

- FlyEnv with an activated license (FlyEnv requires one to install plugins)
- A PHP 8.2+ version that FlyEnv lists in its PHP module
- [Composer](https://getcomposer.org) available on your `PATH` (check with `composer --version`)
- Git, and SSH keys or an `auth.json` if you use private repositories
- Optional: Mailpit running in FlyEnv, to catch outgoing mail

## Install

1. In FlyEnv, open **Settings** and select the **Plugin Market** tab.
2. Select **Third-party sources**.
3. Paste this address into "Add a registry source" and click **Add source**:

       https://raw.githubusercontent.com/helmutkaufmann/flyenv-wintercms/main/release/registry.json

4. Click **Install** next to "Winter CMS Manager" and confirm the third-party warning.
   FlyEnv does not review third-party plugins; they can access files, processes and the network.
5. **Winter CMS** appears in the sidebar under **Site**. No restart is needed. If it is missing,
   enable it under **Settings → Module**.

## Create your first project

1. Open **Winter CMS** and click **New project**.
2. Choose an empty folder, a PHP version, a local domain such as `mysite.test`, and an admin
   login, email and password.
3. Keep "Add FlyEnv site" checked to create the website, then click **Create**. This downloads
   packages and takes a few minutes.
4. Make sure your web server and PHP-FPM are running, then open `http://mysite.test` and
   `http://mysite.test/backend`.

New projects use SQLite and Winter 1.3, which is a development branch, not a stable release.

## Set up from an existing composer.json

In **New project** or **Import composer.json**, choose the `composer.json` in your existing project's
folder. Its packages are installed with Composer, and its plugins that were not installed with
Composer are copied. Its themes are copied without text blocks, static pages and menus, and its
active theme is activated, along with its theme settings and the list of allowed blocks. If the home page is a static page, you
get "404" until you create it. Plugins disabled there are disabled here too. If a copied plugin's migration fails, it is disabled and named in the log.

## Copy themes and plugins from another project

1. In the target project, click **Copy from project** and choose the source project's folder.
2. All themes are selected, "Theme only" is on, and the source's active theme is chosen under
   "Activate theme". Change any of these if needed, then click **Copy**.

All plugins are selected too. Those the source installed with Composer are installed with Composer;
the others are copied.

"Theme only" leaves out text blocks, static pages and menus. CMS pages are still copied. A theme
that already exists in the target is replaced, and the old version is kept in the backup folder.

## Troubleshooting

**"Forbidden" in the browser:** the FlyEnv site probably points to a folder that was moved or
deleted. Under **Site**, edit the entry and set its root to your project's `public` folder.
"Add site" does not change a domain that already exists.

## Update the plugin

Open **Settings → Plugin Market → Third-party sources**, click **Refresh**, then install the new
version. GitHub may take a few minutes to serve a new release.

## Features

See [wintercms/README.md](wintercms/README.md) for all features and their limits.

## Build from source

Copy `wintercms/` to `plugins/wintercms` in a FlyEnv checkout, run `yarn install`, then
`yarn plugin:build wintercms`. A rebuild changes the checksum: upload the archive as a release
asset and update `release/registry.json` together.

License: MIT
