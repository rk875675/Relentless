import { useEffect, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useAuth } from '@/lib/auth-context';
import { trackPushOpened } from '@/lib/core-analytics';

const HANDLED_KEY = 'relentless:push_open_handled';

type PushData = {
  kind?: string;
  lessonId?: string;
  templateKey?: string;
  slot?: string;
};

type NotificationResponse = {
  notification: {
    request: {
      identifier: string;
      content: { data?: unknown };
    };
  };
};

function parsedResponse(response: NotificationResponse | null): { id: string; data: PushData } | null {
  if (!response) return null;
  const data = response.notification.request.content.data as PushData | undefined;
  if (!data || data.kind !== 'workout_reminder') return null;
  return { id: response.notification.request.identifier, data };
}

/** Opens the day's session when a reminder is tapped. Ignores a tap already handled. */
export function PushNotificationOpen() {
  const router = useRouter();
  const { session, loading } = useAuth();
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const pendingLesson = useRef<string | null>(null);

  useEffect(() => {
    let remove = () => {};
    let cancelled = false;

    const open = (lessonId: string) => {
      if (sessionRef.current) {
        router.push(`/lesson/${lessonId}?wod=1` as never);
        return;
      }
      pendingLesson.current = lessonId;
    };

    const handle = async (response: NotificationResponse | null) => {
      const parsed = parsedResponse(response);
      if (!parsed) return;
      const seen = await AsyncStorage.getItem(HANDLED_KEY);
      if (seen === parsed.id) return;
      await AsyncStorage.setItem(HANDLED_KEY, parsed.id);
      trackPushOpened({
        template_key: parsed.data.templateKey ?? null,
        slot: parsed.data.slot ?? null,
        lesson_id: parsed.data.lessonId ?? null,
      });
      if (parsed.data.lessonId) open(parsed.data.lessonId);
    };

    void (async () => {
      const Notifications = await import('expo-notifications');
      const last = await Notifications.getLastNotificationResponseAsync();
      if (!cancelled) await handle(last as NotificationResponse | null);
      const sub = Notifications.addNotificationResponseReceivedListener((response) => {
        void handle(response as NotificationResponse);
      });
      remove = () => sub.remove();
    })();

    return () => {
      cancelled = true;
      remove();
    };
  }, [router]);

  useEffect(() => {
    if (loading || !session || !pendingLesson.current) return;
    const lessonId = pendingLesson.current;
    pendingLesson.current = null;
    router.push(`/lesson/${lessonId}?wod=1` as never);
  }, [loading, session, router]);

  return null;
}
