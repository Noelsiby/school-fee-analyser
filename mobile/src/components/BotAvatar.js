// A small friendly robot face that bobs gently and blinks. Pure views, no images.
import { useEffect, useRef } from 'react';
import { View, Animated, Easing } from 'react-native';
import { C } from '../lib/theme';

export default function BotAvatar({ size = 56, busy = false }) {
  const bob = useRef(new Animated.Value(0)).current;
  const blink = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const dur = busy ? 350 : 1100;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: dur, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: dur, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [bob, busy]);

  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(2400),
      Animated.timing(blink, { toValue: 0.1, duration: 90, useNativeDriver: true }),
      Animated.timing(blink, { toValue: 1, duration: 120, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [blink]);

  const k = size / 56;
  const y = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -4 * k] });
  const wave = bob.interpolate({ inputRange: [0, 1], outputRange: ['-8deg', '8deg'] });

  return (
    <Animated.View style={{ width: size, height: size + 6 * k, alignItems: 'center', transform: [{ translateY: y }] }}>
      {/* antenna */}
      <Animated.View style={{ transform: [{ rotate: wave }], alignItems: 'center' }}>
        <View style={{ width: 8 * k, height: 8 * k, borderRadius: 4 * k, backgroundColor: '#fbbf24' }} />
        <View style={{ width: 2 * k, height: 5 * k, backgroundColor: C.navy }} />
      </Animated.View>
      {/* head */}
      <View style={{ width: size, height: size * 0.82, borderRadius: size * 0.3, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: size * 0.78, height: size * 0.56, borderRadius: size * 0.22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
          <Animated.View style={{ flexDirection: 'row', gap: 10 * k, transform: [{ scaleY: blink }] }}>
            <View style={{ width: 8 * k, height: 10 * k, borderRadius: 5 * k, backgroundColor: C.navy }} />
            <View style={{ width: 8 * k, height: 10 * k, borderRadius: 5 * k, backgroundColor: C.navy }} />
          </Animated.View>
          <View style={{ marginTop: 4 * k, width: 16 * k, height: 8 * k, borderBottomLeftRadius: 8 * k, borderBottomRightRadius: 8 * k, borderWidth: 2 * k, borderTopWidth: 0, borderColor: C.navy }} />
        </View>
      </View>
      {/* cheeks */}
      <View style={{ position: 'absolute', top: size * 0.62, left: size * 0.08, width: 7 * k, height: 5 * k, borderRadius: 4 * k, backgroundColor: '#fda4af', opacity: 0.8 }} />
      <View style={{ position: 'absolute', top: size * 0.62, right: size * 0.08, width: 7 * k, height: 5 * k, borderRadius: 4 * k, backgroundColor: '#fda4af', opacity: 0.8 }} />
    </Animated.View>
  );
}
