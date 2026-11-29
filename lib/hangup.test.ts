import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findHangup, type Line } from './hangup.ts';

const greeting: Line = { role: 'assistant', text: 'नमस्ते! Ravi General Stores में फ़ोन करने के लिए धन्यवाद। कृपया अपना सीक्रेट फ़्रेज़ बताइए।' };
const agent = (text: string): Line => ({ role: 'assistant', text });
const caller = (text: string): Line => ({ role: 'user', text });

test("agent's goodbye after the order ends the call (real call, order #8)", () => {
  const lines = [
    greeting,
    caller('हां जी।'),
    agent('आपका ऑर्डर सफलतापूर्वक प्लेस हो गया है। ऑर्डर नंबर आठ है। धन्यवाद, और अलविदा!'),
  ];
  assert.deepEqual(findHangup(lines, 0, false), { by: 'agent', phrase: 'अलविदा', line: 2 });
});

test("caller's bye ends the call once nothing is pending", () => {
  assert.equal(findHangup([greeting, caller('हां जी, थैंक यू। बाय बाय।')], 0, false)?.by, 'caller');
  assert.equal(findHangup([greeting, caller('ok bye')], 0, false)?.phrase, 'bye');
  assert.equal(findHangup([greeting, caller('हां जी, थैंक यू')], 0, false)?.phrase, 'थैंक यू');
  assert.equal(findHangup([greeting, caller("No, that's all, thanks")], 0, false)?.by, 'caller');
});

test('the greeting\'s "धन्यवाद" / "thank you for calling" never ends the call', () => {
  assert.equal(findHangup([greeting], 0, false), null);
  assert.equal(findHangup([agent('Thank you for calling Ravi General Stores.'), agent('Thank you, one moment.')], 0, false), null);
});

test('mid-order the caller\'s closers mean "place it", not "hang up"', () => {
  assert.equal(findHangup([greeting, caller("That's all.")], 0, true), null);
  assert.equal(findHangup([greeting, caller('बस इतना ही, धन्यवाद')], 0, true), null);
  assert.equal(findHangup([greeting, caller('ok bye')], 0, true), null);
  // The agent's own goodbye still ends it.
  assert.equal(findHangup([greeting, agent('ठीक है, अलविदा!')], 0, true)?.by, 'agent');
});

test('requests that only contain a closer word do not end the call', () => {
  assert.equal(findHangup([greeting, caller('धन्यवाद, मुझे दूध और चीनी चाहिए')], 0, false), null);
  assert.equal(findHangup([greeting, caller('मुझे दूध नहीं चाहिए, चीनी चाहिए')], 0, false), null);
  assert.equal(findHangup([greeting, caller('Tata salt one kilo')], 0, false), null);
  assert.equal(findHangup([greeting, caller('Thanks, and add two Maggi please')], 0, false), null);
});

test("a line that grows while spoken is caught once the goodbye arrives (real call, order #9)", () => {
  // Poll 1: Agora has only the start of the agent's line. The route then marks
  // checked = length - 1, so the newest line is looked at again on the next poll.
  const partial = [greeting, caller('Yes.'), agent('Your order has been placed successfully.')];
  assert.equal(findHangup(partial, 0, false), null);
  const checked = partial.length - 1;
  // Poll 2: the same line, now complete.
  const full = [greeting, caller('Yes.'), agent('Your order has been placed successfully.Your order number is 9.Thank you for calling!Goodbye.')];
  assert.deepEqual(findHangup(full, checked, false), { by: 'agent', phrase: 'goodbye', line: 2 });
});

test('English lines without spaces after punctuation still match', () => {
  assert.equal(findHangup([greeting, agent('Alright,have a great day!Goodbye.')], 0, false)?.by, 'agent');
});

test("the agent's sign-off without the goodbye word ends the call (real call, no order)", () => {
  const lines = [greeting, caller("I don't want to buy anything."), agent('Thank you!Have a great day!')];
  assert.deepEqual(findHangup(lines, 0, false), { by: 'agent', phrase: 'have a great day', line: 2 });
  // From the caller it is just politeness, not an agent sign-off rule.
  assert.equal(findHangup([greeting, caller('have a great day, I need milk and bread too')], 0, false), null);
});

test('only lines from `from` on are checked', () => {
  const lines = [greeting, caller('thank you'), agent('What would you like?')];
  assert.equal(findHangup(lines, 2, false), null);
  assert.equal(findHangup(lines, 1, false)?.line, 1);
});
