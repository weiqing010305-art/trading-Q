# PineTS 0.13.1

LuxAlgo, [PineTS](https://github.com/LuxAlgo/PineTS/tree/100357e4297209e4693a75b3f56005ce6a73b259), AGPL-3.0-only. See [LICENSE.txt](LICENSE.txt) and the upstream [commercial option](https://github.com/LuxAlgo/PineTS/blob/main/LICENSE-COMMERCIAL.md).

The browser bundle and its source map with embedded sources are unmodified files from [the npm distribution](https://registry.npmjs.org/pinets/-/pinets-0.13.1.tgz). The license file was copied from package/LICENSE. The worker loads the bundle locally. No runtime CDN or npm install is needed.

- npm integrity `sha512-iBIWiuapykqPHHg0EFByRFpuwHX17etDoFN8HNsG7Idqd5fwjawkl7Fxb3Y2dAJSiXniluJHrD+NFLrAdDj2Ow==`
- Browser JS SHA-256 `dbc3e05a33a127e784737e90991cbb0bad85204b7e2cae167dd0f1e0678e7379`

Retrieve the corresponding build configuration, dependencies and complete upstream source at the pinned Git commit above. To reproduce the vendored files use `npm pack pinets@0.13.1 --ignore-scripts`, verify the tarball integrity and extract package/dist/pinets.min.browser.js, its .map file and package/LICENSE. Review licensing before redistribution or offering a network service.
