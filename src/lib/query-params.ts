import { useRoute } from 'expo-router/react-navigation';

/**
 * The current screen's params, as they were sent. `useLocalSearchParams` decodes them a second time,
 * so a file called "50%25 off.md" would open "50% off.md". Use this for anything a person named:
 * branches, tags and paths.
 */
export const useQueryParams = <P extends string>() => (useRoute().params ?? {}) as Partial<Record<P, string>>;
