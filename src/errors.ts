/** Thrown by modules that are specified in the README but not wired yet. */
export class NotImplemented extends Error {
  constructor(module: string) {
    super(`${module} is not implemented`);
    this.name = "NotImplemented";
  }
}
