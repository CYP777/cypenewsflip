import { useEffect, useState } from "react";

// เรียก API ใหม่ทุกครั้งที่ key เปลี่ยน; คืน { data, error } ของ key ล่าสุดเท่านั้น
export function useFetch(key, fetcher) {
  const [state, setState] = useState({ key: null, data: null, error: null });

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
  }, [key]);

  if (state.key !== key) return { data: null, error: null, loading: key != null };
  return { ...state, loading: false };
}
