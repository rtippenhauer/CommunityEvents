import { describe, expect, it } from 'vitest';
import { retitleForRename } from './event-location-snapshot.util';

// Renaming a location used to leave the old name on the title of every event
// already scheduled there, because the title is its own column written once at
// creation. Only a title this app composed may be rewritten -- see the
// function's own comment for why a looser match would be worse than the bug.
describe('retitleForRename', () => {
  const previous = '1198 Smiley Ave';
  const next = "Izzy's";

  it('rewrites a title the event form generated', () => {
    expect(retitleForRename(`Event at ${previous}`, previous, next, 'Event')).toBe(`Event at ${next}`);
  });

  it('rewrites a title generated under the community own term', () => {
    expect(retitleForRename(`Supper at ${previous}`, previous, next, 'Supper')).toBe(`Supper at ${next}`);
  });

  it('rewrites the legacy DinnerBears prefix, whatever the term is now', () => {
    expect(retitleForRename(`Bear Dinner at ${previous}`, previous, next, 'Event')).toBe(
      `Bear Dinner at ${next}`,
    );
  });

  it('leaves a title someone typed alone, even when it names the old place', () => {
    const typed = `Terry's birthday at ${previous}, bring a dish`;
    expect(retitleForRename(typed, previous, next, 'Event')).toBeNull();
    expect(retitleForRename(`Dinner at ${previous}`, previous, next, 'Event')).toBeNull();
  });

  it('leaves a title generated from a different place alone', () => {
    expect(retitleForRename('Event at The Precinct', previous, next, 'Event')).toBeNull();
  });

  it('does nothing when the name did not actually change', () => {
    expect(retitleForRename(`Event at ${previous}`, previous, previous, 'Event')).toBeNull();
  });
});
