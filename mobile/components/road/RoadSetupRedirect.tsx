import { useEffect } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { colors } from '@/lib/theme';

/**
 * Home for road users who still owe setup (`needs_setup` / `needs_event`): opens /road-setup once,
 * then leaves a way back in so backing out of setup never traps or loops.
 */
export function RoadSetupRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.push('/road-setup' as any);
    // Once per mount: coming back to this screen must not re-open setup by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={styles.screen}>
      <TouchableOpacity
        style={styles.button}
        activeOpacity={0.85}
        onPress={() => router.push('/road-setup' as any)}
        accessibilityRole="button"
      >
        <Text style={styles.buttonText}>[Finish setting up your road]</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  button: {
    height: 48,
    paddingHorizontal: 24,
    borderRadius: 12,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.white,
  },
});
