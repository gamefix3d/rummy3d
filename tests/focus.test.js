import test from 'node:test';
import assert from 'node:assert/strict';
import { focusKeyAction, pickTopLevel } from '../src/focus.js';


test('pickTopLevel keeps only outermost nodes and preserves order', () => {
  const card = { name: 'card' };
  const btn = { name: 'btn' };
  const other = { name: 'other' };
  const contains = (a, b) => a === card && b === btn;
  assert.deepEqual(pickTopLevel([card, btn, other], contains), [card, other]);
  assert.deepEqual(pickTopLevel([btn, card], contains), [card]);
  assert.deepEqual(pickTopLevel([], contains), []);
  assert.deepEqual(pickTopLevel([btn], contains), [btn]);
});

test('Alt+F toggles focus mode, even while focused', () => {
  const e = { code: 'KeyF', key: 'ƒ', altKey: true, target: { tagName: 'BODY' } };
  assert.equal(focusKeyAction(e, false), 'toggle');
  assert.equal(focusKeyAction(e, true), 'toggle');
});

test('plain F (used by games for Flip) and Ctrl/Cmd combos never toggle', () => {
  assert.equal(focusKeyAction({ code: 'KeyF', key: 'f', target: { tagName: 'BODY' } }, false), null);
  assert.equal(focusKeyAction({ code: 'KeyF', key: 'F', shiftKey: true, target: { tagName: 'BODY' } }, false), null);
  assert.equal(focusKeyAction({ code: 'KeyF', altKey: true, ctrlKey: true, target: { tagName: 'BODY' } }, false), null);
  assert.equal(focusKeyAction({ code: 'KeyF', altKey: true, metaKey: true, target: { tagName: 'BODY' } }, false), null);
});

test('Escape leaves focus mode only when it is on', () => {
  const esc = { key: 'Escape', target: { tagName: 'BODY' } };
  assert.equal(focusKeyAction(esc, true), 'exit');
  assert.equal(focusKeyAction(esc, false), null);
});

test('keys typed into form fields are ignored', () => {
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
    assert.equal(focusKeyAction({ code: 'KeyF', altKey: true, target: { tagName } }, false), null);
    assert.equal(focusKeyAction({ key: 'Escape', target: { tagName } }, true), null);
  }
  assert.equal(focusKeyAction({ code: 'KeyF', altKey: true, target: { tagName: 'DIV', isContentEditable: true } }, false), null);
});

test('already-handled events are ignored', () => {
  assert.equal(focusKeyAction({ code: 'KeyF', altKey: true, defaultPrevented: true, target: { tagName: 'BODY' } }, false), null);
});
