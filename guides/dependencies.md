# Dependencies

- Lock files are in git, one for each package manager. Installing never changes them (`--frozen-lockfile`, `npm ci`, `--locked`).
- Look every week for updates and security notices. Security first, as soon as it shows.
- Small updates together in one commit; each major version alone, after reading its changes.
- Hold a version back only with the reason written in the commit.
- An update touches everyone's builds: land it alone, quickly, and tell the others.
- Before adding one: is it maintained, and is it worth what it adds to build and install?
