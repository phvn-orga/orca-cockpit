systeminformation 5.33.40 (MIT, https://systeminformation.io), the files of the npm package as
published, without its README and its command line. `lib/util.d.ts` is ours: it types the one
internal function we use.

To update it: `npm pack systeminformation@<version>`, then replace `lib/`, `package.json` and
`LICENSE`, keep `lib/util.d.ts`, and drop `lib/cli.js`.
