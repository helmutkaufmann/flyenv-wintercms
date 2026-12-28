# Winter CMS Manager (unofficial)

FlyEnv plugin to create and manage local Winter CMS projects. Not affiliated with or
endorsed by the Winter CMS project. macOS only for now; License: MIT.

## Features

- New project: `composer create-project wintercms/winter` (1.3 development branch, PHP 8.2+), SQLite, migrations, admin account,
  `public/` mirror, optional FlyEnv site
- Add an existing Winter project
- Info, migrate, clear cache, back up, restore, `composer update`, add a plugin with `composer require`
- Import from another `composer.json` (new or existing project): `require`, `require-dev`,
  `repositories` (relative `path` repositories are made absolute), `allow-plugins` and
  `minimum-stability`. Winter core and `laravel/framework` keep the project's versions;
  scripts, audit and TLS settings are not copied.
- If the imported `composer.json` belongs to a Winter project, its plugins that Composer does
  not install are copied as well (without `.git`), with the libraries they name. A plugin whose
  migration fails is disabled and reported in the log. Plugins disabled in that project are
  disabled too (also after "Copy from project"). Its themes are copied without `content/` and
  `meta/`, and its active theme is activated. Theme settings saved in the backend are copied
  where the project has none (images attached to them are not). If a block plugin keeps a list of
  allowed blocks, that list is copied where the project allows none. A theme whose home page is a
  static page shows "404" until that page exists.
- Private repositories: an `auth.json` next to the imported file is copied (mode 600);
  SSH keys and the global Composer credentials are used as usual. Prompts are disabled, so
  missing credentials make the task fail.
- Copy themes (layouts, pages, partials, assets), local plugins and media from another
  project. By default all themes are selected, "Theme only" is on, and the target switches to
  the source project's active theme. Untick what you don't want.
  - "Theme only" leaves out `content/` (text blocks, static pages) and `meta/` (menus); the
    target keeps its own. CMS pages under `pages/` are still copied.
  - Plugins the source installed with Composer are installed with Composer (with the source's
    repositories and `auth.json`). The others are copied, without their `.git` folders, and the
    libraries named in their `composer.json` are installed. A library that can't be installed is
    reported as a warning in the log.
  - All plugins are selected by default.
  - A theme or copied plugin that already exists is replaced; the old version is kept in the backup folder.
  - The active theme is read from the source's database. If that is not reachable, pick the
    theme under "Activate theme".
  - Database content (theme settings, database templates) is not copied, and no asset build
    (`npm`) is run.
- Send mail to Mailpit: sets the `MAIL_*` lines in `.env` (mail settings saved in the Winter
  backend take precedence). Mailpit has to be running.
- Add a FlyEnv site for any project

## Requirements

A PHP version installed in FlyEnv and `composer` on the PATH.

## Limits

- New projects use SQLite and Winter 1.3, which is not a stable release yet. Winter 1.2 is not
  offered because Composer blocks its `composer/installers` dependency (security advisory).
- Backups contain `.env`, the Composer files and a SQLite database. They do not contain
  MySQL/PostgreSQL data, uploads or themes. Restore backs up the current state first.
- Backups include `.env` secrets and stay in `<FlyEnv data>/wintercms/backups`.

## Develop

    yarn plugin:dev wintercms
    yarn plugin:build wintercms
