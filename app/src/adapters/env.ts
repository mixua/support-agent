/** Every side-effecting adapter declares which environment it talks to. */
export interface EnvironmentBound {
  readonly environment: "test" | "production";
  readonly name: string;
}

/** AC-13: the demo refuses to start when a side-effecting tool is wired to a non-test system. */
export function assertTestEnvironment(adapters: EnvironmentBound[]): void {
  const bad = adapters.filter((a) => a.environment !== "test");
  if (bad.length) {
    throw new Error(`Refusing to start: adapters not bound to the test environment: ${bad.map((a) => a.name).join(", ")}`);
  }
}

export function maskEmail(email: string): string {
  const [user, domain] = email.trim().toLowerCase().split("@");
  if (!user || !domain) return "***";
  return `${user[0]}***@${domain}`;
}

export const normaliseEmail = (e: string) => e.trim().toLowerCase();

export type Clock = () => Date;
export const systemClock: Clock = () => new Date();
