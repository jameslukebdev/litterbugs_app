import { expect, it } from 'vitest';
import { cleanupEstimate, planError, readPlan } from './cleanup-plan';
it.each([
  [{hours:'0.5'}, '1 person · 30 min'],
  [{hours:'8',capacity:'3'}, '1 person · 8 hr'],
  [{hours:'9',capacity:'2'}, '2 people · 4 hr 30 min'],
  [{hours:'16',capacity:'3'}, '2 people · 8 hr'],
  [{hours:'18',capacity:'4'}, '3 people · 6 hr'],
  [{hours:'9',capacity:'1'}, '1 person · 9 hr'],
  [{hours:'4',haul:true}, '1 person · 4 hr · Truck'],
  [{hours:'1',lift:'two',liftMinutes:'15'}, '2 people · 1 hr 15 min'],
  [{hours:'1',lift:'group',lifters:'3'}, '3 people'],
  [{grabber:true,haul:true}, '1 person · Grabber +1'],
])('recommends a team from the reported work (%j)', (answers, expected) => {
  expect(cleanupEstimate(answers).label).toBe(expected);
});
it('requests the missing parallel capacity for more than a day of work', () => {
  expect(planError(readPlan({hours:'9'}))).toContain('same time');
});
