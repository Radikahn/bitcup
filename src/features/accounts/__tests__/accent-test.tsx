import { act, fireEvent, screen } from '@testing-library/react-native';
import { Storage } from 'expo-sqlite/kv-store';
import { StyleSheet } from 'react-native';

import { renderApp } from '@/test-utils';
import { DEFAULT_ACCENT, setAccent } from '@/ui';
import { hexToHsv } from '@/ui/color';
import { paletteFor } from '@/ui/palette';
import { describeColor } from '../describe-color';

const saved = () => Storage.getItemSync('accent');
const hexField = () => screen.getByLabelText('Hex code');
const textColor = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style).color;

beforeEach(() => act(() => setAccent(DEFAULT_ACCENT)));

test('settings leads to the accent colour', async () => {
  await renderApp('/settings');
  await fireEvent.press(await screen.findByRole('link', { name: 'Accent colour' }));
  expect(await screen.findByLabelText('Colour wheel')).toBeTruthy();
});

test('a suggestion recolours the app, is remembered, and can be undone', async () => {
  await renderApp('/settings/accent');
  await fireEvent.press(await screen.findByRole('radio', { name: 'Raspberry' }));
  expect(saved()).toBe('#D81E5B');
  expect(screen.getByRole('radio', { name: 'Raspberry' })).toBeChecked();
  expect(hexField().props.value).toBe('#D81E5B');
  expect(textColor('Suggestions')).toBe(paletteFor('#D81E5B', 'light').text);

  await fireEvent.press(screen.getByRole('button', { name: 'Reset to Lagoon' }));
  expect(saved()).toBe(DEFAULT_ACCENT);
  expect(screen.queryByRole('button', { name: 'Reset to Lagoon' })).toBeNull();
});

test('a hex code applies once it is complete', async () => {
  await renderApp('/settings/accent');
  await screen.findByLabelText('Hex code');
  await fireEvent.changeText(hexField(), '#b14');
  expect(saved()).toBe(DEFAULT_ACCENT);
  await fireEvent.changeText(hexField(), '#b14ce0');
  expect(saved()).toBe('#B14CE0');
});

test('a short hex code applies on leaving the field, and nonsense is dropped', async () => {
  await renderApp('/settings/accent');
  await screen.findByLabelText('Hex code');
  await fireEvent.changeText(hexField(), '#f80');
  await fireEvent(hexField(), 'blur');
  expect(saved()).toBe('#FF8800');
  await fireEvent.changeText(hexField(), 'orange');
  await fireEvent(hexField(), 'blur');
  expect(saved()).toBe('#FF8800');
  expect(hexField().props.value).toBe('#FF8800');
});

test('VoiceOver can turn the wheel and change the brightness', async () => {
  await renderApp('/settings/accent');
  const adjust = (label: string, actionName: string) => fireEvent(screen.getByLabelText(label), 'accessibilityAction', { nativeEvent: { actionName } });
  await screen.findByLabelText('Colour wheel');
  const before = hexToHsv(DEFAULT_ACCENT);

  await adjust('Colour wheel', 'increment');
  expect(hexToHsv(saved()!).h).toBeCloseTo(before.h + 15, -0.5);
  expect(screen.getByLabelText('Colour wheel').props.accessibilityValue.text).toBe('Dark blue');

  await adjust('Brightness', 'increment');
  expect(hexToHsv(saved()!).v).toBeCloseTo(before.v + 0.05, 1);
});

test.each([
  ['#0B7F86', 'Dark teal'],
  ['#D81E5B', 'Pink'],
  ['#FFB000', 'Bright orange'],
  ['#5C6166', 'Grey'],
  ['#000000', 'Black'],
  ['#FFFFFF', 'White'],
])('describes %s as %s', (hex, words) => {
  expect(describeColor(hexToHsv(hex))).toBe(words);
});
