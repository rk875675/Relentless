import { useEffect, useRef } from 'react';
import {
  Animated,
  Image,
  StyleSheet,
  View,
  type ImageSourcePropType,
  type ImageStyle,
  type StyleProp,
} from 'react-native';
import { colors } from '@/lib/theme';

type Props = {
  source: ImageSourcePropType;
  style?: StyleProp<ImageStyle>;
  resizeMode?: 'cover' | 'contain' | 'stretch' | 'center';
};

// Remote URLs that have already decoded once render immediately on revisit
// without re-fading.
const loadedUris = new Set<string>();

function remoteUri(source: ImageSourcePropType): string | null {
  if (typeof source === 'object' && source && 'uri' in source && typeof source.uri === 'string') {
    return source.uri;
  }
  return null;
}

/**
 * Remote photos fade in over a flat placeholder so they don't pop.
 * Bundled assets render directly as a plain Image with exact sizing.
 */
export function FadeImage({ source, style, resizeMode = 'cover' }: Props) {
  const uri = remoteUri(source);
  if (!uri) {
    return <Image source={source} style={style} resizeMode={resizeMode} />;
  }
  return <RemoteFadeImage uri={uri} source={source} style={style} resizeMode={resizeMode} />;
}

function RemoteFadeImage({
  uri,
  source,
  style,
  resizeMode,
}: Props & { uri: string }) {
  const alreadyLoaded = loadedUris.has(uri);
  const opacity = useRef(new Animated.Value(alreadyLoaded ? 1 : 0)).current;
  const revealedUri = useRef<string | null>(alreadyLoaded ? uri : null);
  const failed = useRef(false);

  const reveal = () => {
    if (failed.current || revealedUri.current === uri) return;
    revealedUri.current = uri;
    loadedUris.add(uri);
    Animated.timing(opacity, {
      toValue: 1,
      duration: 160,
      useNativeDriver: true,
    }).start();
  };

  useEffect(() => {
    failed.current = false;
    if (loadedUris.has(uri) || revealedUri.current === uri) {
      revealedUri.current = uri;
      opacity.setValue(1);
      return;
    }
    opacity.setValue(0);
    const fallback = setTimeout(() => {
      if (failed.current || revealedUri.current === uri) return;
      revealedUri.current = uri;
      opacity.setValue(1);
    }, 900);
    return () => clearTimeout(fallback);
  }, [opacity, uri]);

  return (
    <View style={[styles.frame, style]}>
      <Animated.Image
        source={source}
        resizeMode={resizeMode}
        fadeDuration={0}
        style={[styles.fill, { opacity }]}
        onLoad={reveal}
        onError={() => {
          failed.current = true;
        }}
        onLoadEnd={() => {
          if (!failed.current) reveal();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    backgroundColor: colors.surfaceLight,
    overflow: 'hidden',
  },
  fill: {
    width: '100%',
    height: '100%',
  },
});
