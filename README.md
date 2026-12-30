<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/forklift-logo-dark.png">
    <img src="assets/forklift-logo.png" alt="Forklift" width="560">
  </picture>
</h1>

Several people or AI agents on one computer, in one repository, without waiting for each other's builds or breaking the main branch.
It works with any language or framework.

**[See how it works](https://forklift.element3labs.com/)** · [Documentation](https://forklift.element3labs.com/docs/) · [Changelog](https://forklift.element3labs.com/changelog/)

## Install

```sh
curl -fsSL https://forklift.element3labs.com/install | sh
```

It needs Node 22 or later, git 2.39 or later and `lsof`, on macOS or Linux. Run it again to bring forklift up to date.

## Start

```sh
cd my-project
forklift init --keep
forklift doctor
forklift check
```

Without `--keep`, the first `init` also removes the project's old worktrees, after saving their work, and empties its builds.
Then read [how a task goes](https://forklift.element3labs.com/docs/start/).

## Work on forklift

The documentation is written in [DOCUMENTATION.md](DOCUMENTATION.md): the website and `forklift guide` are made from it.
See [Working on forklift](https://forklift.element3labs.com/docs/working-on-forklift/).
