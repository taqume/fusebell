/** npm's own rules for version ranges. The package has no types. */
declare module "semver/functions/satisfies.js" {
  export default function satisfies(version: string, range: string, loose?: boolean): boolean;
}
