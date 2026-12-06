import { describe, expect, it } from 'vitest';
import { buildMentorPrompt, clip, parseMentorResponse, MENTOR_SYSTEM_PROMPT } from '../domain/mentor';

const question = {
  subject: 'Physics',
  topic: 'Moment of inertia',
  stem: 'The moment of inertia of a solid sphere is',
  concept: 'Depends on mass distribution about the axis',
  hint: 'Use I = (2/5)MR^2 for a solid sphere',
  solution: 'I = 2/5 MR^2',
};

describe('mentor prompt', () => {
  it('carries the question context and the stage', () => {
    const { system, user } = buildMentorPrompt(question, 2, 'I think it is MR squared');
    expect(system).toBe(MENTOR_SYSTEM_PROMPT);
    expect(user).toContain('Moment of inertia');
    expect(user).toContain('Current stage: 2 of 4');
    expect(user).toContain('I think it is MR squared');
  });

  it('keeps the solution out of the prompt below stage 4 wording', () => {
    const { user } = buildMentorPrompt(question, 1, 'help');
    expect(user).toContain('only reveal at stage 4');
  });

  it('caps long input instead of sending it whole', () => {
    const long = 'x'.repeat(5000);
    const { user } = buildMentorPrompt(question, 1, long);
    expect(user.length).toBeLessThan(3000);
    expect(clip(long, 10)).toHaveLength(11); // 10 chars + ellipsis
  });

  it('survives an empty question object', () => {
    const { user } = buildMentorPrompt(
      { subject: '', topic: '', stem: '', concept: '', hint: '', solution: '' },
      1,
      'hello',
    );
    expect(user).toContain('hello');
  });
});

describe('mentor response parsing', () => {
  it('parses plain JSON', () => {
    const out = parseMentorResponse('{"reply":"What does it depend on?","stage":1,"offTopic":false}');
    expect(out).toEqual({ reply: 'What does it depend on?', stage: 1, offTopic: false });
  });

  it('parses JSON wrapped in a code fence', () => {
    const out = parseMentorResponse('```json\n{"reply":"Try again","stage":2,"offTopic":false}\n```');
    expect(out?.reply).toBe('Try again');
    expect(out?.stage).toBe(2);
  });

  it('parses JSON surrounded by prose', () => {
    const out = parseMentorResponse('Sure! {"reply":"Step one","stage":3,"offTopic":false} hope that helps');
    expect(out?.reply).toBe('Step one');
  });

  it('clamps the stage into 1..4', () => {
    expect(parseMentorResponse('{"reply":"a","stage":9,"offTopic":false}')?.stage).toBe(4);
    expect(parseMentorResponse('{"reply":"a","stage":-2,"offTopic":false}')?.stage).toBe(1);
    expect(parseMentorResponse('{"reply":"a","stage":"x","offTopic":false}')?.stage).toBe(1);
  });

  it('flags off-topic replies', () => {
    expect(parseMentorResponse('{"reply":"Stay on JEE","stage":1,"offTopic":true}')?.offTopic).toBe(true);
  });

  it('rejects garbage instead of throwing', () => {
    expect(parseMentorResponse('')).toBeNull();
    expect(parseMentorResponse('not json at all')).toBeNull();
    expect(parseMentorResponse('{"stage":1}')).toBeNull();
    expect(parseMentorResponse('{"reply":"   ","stage":1,"offTopic":false}')).toBeNull();
  });
});
