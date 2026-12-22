import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue } from 'react-native';

import { useColors, type ColorToken } from './theme';

/** App icon names mapped to SF Symbols (iOS) and Material Symbols (Android). Add new ones here. */
const icons = {
  account: { ios: 'person.crop.circle', android: 'account_circle' },
  add: { ios: 'plus', android: 'add' },
  approve: { ios: 'checkmark.circle', android: 'check_circle' },
  approved: { ios: 'checkmark.circle.fill', android: 'check_circle' },
  arrowDown: { ios: 'chevron.down', android: 'keyboard_arrow_down' },
  arrowUp: { ios: 'chevron.up', android: 'keyboard_arrow_up' },
  back: { ios: 'chevron.left', android: 'chevron_left' },
  bold: { ios: 'bold', android: 'format_bold' },
  branch: { ios: 'arrow.triangle.branch', android: 'fork_right' },
  check: { ios: 'checkmark', android: 'check' },
  checked: { ios: 'checkmark.square.fill', android: 'check_box' },
  chevron: { ios: 'chevron.right', android: 'chevron_right' },
  close: { ios: 'xmark', android: 'close' },
  code: { ios: 'chevron.left.forwardslash.chevron.right', android: 'code' },
  codeBlock: { ios: 'curlybraces.square', android: 'code_blocks' },
  collapse: { ios: 'rectangle.compress.vertical', android: 'unfold_less' },
  comment: { ios: 'bubble.left', android: 'chat_bubble' },
  commit: { ios: 'smallcircle.filled.circle', android: 'commit' },
  copy: { ios: 'doc.on.doc', android: 'content_copy' },
  declined: { ios: 'xmark.circle.fill', android: 'cancel' },
  delete: { ios: 'trash', android: 'delete' },
  deploy: { ios: 'shippingbox', android: 'deployed_code' },
  download: { ios: 'arrow.down.circle', android: 'download' },
  edit: { ios: 'pencil', android: 'edit' },
  error: { ios: 'exclamationmark.triangle', android: 'warning' },
  expand: { ios: 'rectangle.expand.vertical', android: 'unfold_more' },
  external: { ios: 'arrow.up.right.square', android: 'open_in_new' },
  file: { ios: 'doc.text', android: 'description' },
  filter: { ios: 'line.3.horizontal.decrease', android: 'filter_list' },
  folder: { ios: 'folder.fill', android: 'folder' },
  fork: { ios: 'tuningfork', android: 'fork_right' },
  history: { ios: 'clock.arrow.circlepath', android: 'history' },
  home: { ios: 'house', android: 'home' },
  italic: { ios: 'italic', android: 'format_italic' },
  jumpToEnd: { ios: 'arrow.down.to.line', android: 'vertical_align_bottom' },
  key: { ios: 'key', android: 'key' },
  link: { ios: 'link', android: 'link' },
  list: { ios: 'list.bullet', android: 'format_list_bulleted' },
  lock: { ios: 'lock', android: 'lock' },
  merge: { ios: 'arrow.triangle.merge', android: 'merge' },
  more: { ios: 'ellipsis', android: 'more_horiz' },
  palette: { ios: 'paintpalette', android: 'palette' },
  pause: { ios: 'pause.circle', android: 'pause_circle' },
  people: { ios: 'person.2', android: 'group' },
  pipeline: { ios: 'bolt', android: 'bolt' },
  play: { ios: 'play.fill', android: 'play_arrow' },
  project: { ios: 'square.stack.3d.up', android: 'stacks' },
  pullRequest: { ios: 'arrow.triangle.pull', android: 'rebase' },
  refresh: { ios: 'arrow.clockwise', android: 'refresh' },
  repository: { ios: 'tray.full', android: 'inventory_2' },
  requestChanges: { ios: 'minus.circle', android: 'do_not_disturb_on' },
  schedule: { ios: 'calendar.badge.clock', android: 'schedule' },
  search: { ios: 'magnifyingglass', android: 'search' },
  settings: { ios: 'gearshape', android: 'settings' },
  share: { ios: 'square.and.arrow.up', android: 'share' },
  snippet: { ios: 'curlybraces', android: 'data_object' },
  stop: { ios: 'stop.fill', android: 'stop' },
  suggestion: { ios: 'plusminus', android: 'difference' },
  swap: { ios: 'arrow.left.arrow.right', android: 'swap_horiz' },
  tag: { ios: 'tag', android: 'sell' },
  task: { ios: 'checklist', android: 'checklist' },
  unchecked: { ios: 'square', android: 'check_box_outline_blank' },
  upload: { ios: 'arrow.up.circle', android: 'upload' },
  webhook: { ios: 'antenna.radiowaves.left.and.right', android: 'webhook' },
  workspace: { ios: 'building.2', android: 'domain' },
} satisfies Record<string, Extract<SymbolViewProps['name'], object>>;
export type IconName = keyof typeof icons;

interface IconProps {
  name: IconName;
  size?: number;
  color?: ColorToken;
  /** For colours that aren't tokens, such as language swatches. */
  tint?: ColorValue;
}
/** Decorative: hidden from VoiceOver. Label the control around it instead. */
export function Icon({ name, size = 20, color = 'textMuted', tint }: IconProps) {
  const colors = useColors();
  return (
    <SymbolView
      name={icons[name]}
      size={size}
      tintColor={tint ?? colors[color]}
      style={{ width: size, height: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

/** The SF Symbol for `Stack.Toolbar` and other native APIs that take a name directly. */
export const sfSymbol = (name: IconName) => icons[name].ios;
