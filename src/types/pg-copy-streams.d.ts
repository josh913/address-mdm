declare module 'pg-copy-streams' {
  import type { Submittable } from 'pg';

  export function from(query: string): Submittable;
  export function to(query: string): Submittable;
}
