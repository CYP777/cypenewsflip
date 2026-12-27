import { useEffect, useState } from "react";

// เรียก API ใหม่ทุกครั้งที่ key เปลี่ยน; คืน { data, error, retry } ของ key ล่าสุดเท่านั้น
export function useFetch(key, fetcher) {
  const [state, setState] = useState({ key: null, data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setState({ key: null, data: null, error: null });
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    if (key == null) return;
    let cancelled = false;
    fetcher()
      .then((data) => !cancelled && setState({ key, data, error: null }))
      .catch((error) => !cancelled && setState({ key, data: null, error }));
    return () => {
      cancelled = true;
    };
    // fetcher ผูกกับ key อยู่แล้ว
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  if (state.key !== key) return { data: null, error: null, loading: key != null, retry };
  return { ...state, loading: false, retry };
}
