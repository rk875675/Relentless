import { Image, type ImageSourcePropType } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { EventGroup } from '@/lib/road/types';

const TRACK = require('../../../assets/road/event-track.png') as ImageSourcePropType;
const MARATHON = require('../../../assets/road/event-marathon.png') as ImageSourcePropType;
const CROSS_COUNTRY = require('../../../assets/road/event-cross-country.png') as ImageSourcePropType;

type IconProps = {
  color: string;
  size?: number;
};

function Silhouette({ source, color, width, height }: { source: ImageSourcePropType; color: string; width: number; height: number }) {
  return <Image source={source} style={{ width, height, tintColor: color }} resizeMode="contain" accessibilityIgnoresInvertColors />;
}

/** Temporary mark until the "For the love of it" reference arrives. Easy-pace shoe: not a heart. */
function ForTheLoveIcon({ color, size = 40 }: IconProps) {
  return (
    <Svg width={size * 1.35} height={size * 0.78} viewBox="0 0 68 40" accessibilityElementsHidden>
      <Path
        d="M8 24 C8 16 14 12 22 12 H34 C40 12 44 15 48 20 L60 24 C63 25 64 28 62 30 H12 C9 30 8 27 8 24 Z"
        fill={color}
      />
      <Path d="M22 12 C24 8 30 7 34 10" stroke={color} strokeWidth="2.4" strokeLinecap="round" fill="none" />
      <Path d="M18 30 V34 H58 V30" stroke={color} strokeWidth="2.2" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

export function EventGroupIcon({ group, color, size = 40 }: IconProps & { group: EventGroup }) {
  switch (group) {
    case 'cross_country':
      return <Silhouette source={CROSS_COUNTRY} color={color} width={size * 1.85} height={size * 0.56} />;
    case 'track_distance':
      return <Silhouette source={TRACK} color={color} width={size * 1.35} height={size * 0.86} />;
    case 'marathon_beyond':
      return <Silhouette source={MARATHON} color={color} width={size * 0.62} height={size} />;
    case 'for_the_love':
      return <ForTheLoveIcon color={color} size={size} />;
  }
}
