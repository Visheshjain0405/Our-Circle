import React from 'react';
import { View, ScrollView, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cssInterop } from 'nativewind';

// Ensure third-party SafeAreaView accepts NativeWind className prop
cssInterop(SafeAreaView, { className: 'style' });

/**
 * ScreenContainer - Standard screen wrapper providing safe area and scroll management
 *
 * @param {boolean} scrollable
 * @param {boolean} safeArea
 * @param {string} statusBarStyle
 * @param {React.ReactNode} header
 * @param {React.ReactNode} footer
 */
export default function ScreenContainer({
  children,
  scrollable = true,
  safeArea = true,
  statusBarStyle = 'dark-content',
  header,
  footer,
  className = '',
  contentContainerStyle,
  style,
  ...props
}) {
  const Container = safeArea ? SafeAreaView : View;

  return (
    <Container className="flex-1 bg-background" style={style}>
      <StatusBar barStyle={statusBarStyle} backgroundColor="#F4F1FA" />
      {header}

      {scrollable ? (
        <ScrollView
          className={`flex-1 ${className}`}
          contentContainerStyle={[
            { paddingHorizontal: 16, paddingBottom: 32 },
            contentContainerStyle,
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          {...props}
        >
          {children}
        </ScrollView>
      ) : (
        <View className={`flex-1 px-4 ${className}`} {...props}>
          {children}
        </View>
      )}

      {footer}
    </Container>
  );
}
