import { useEffect, useState } from "react";
import { subscribeToasts } from "./toast";

// warning: 읽고 판단해야 하는 안내 (파일 인코딩 등)는 오래 둔다
const DURATION = { error: 6000, warning: 9000, info: 4000, success: 2500 };

const Toasts = () => {
  const [toasts, setToasts] = useState([]);

  useEffect(
    () =>
      subscribeToasts((toast) => {
        setToasts((current) => [...current.filter((item) => item.message !== toast.message), toast].slice(-3));
        setTimeout(() => setToasts((current) => current.filter((item) => item.id !== toast.id)), DURATION[toast.type] || 4000);
      }),
    []
  );

  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <p key={toast.id} className={`toast toast-${toast.type}`}>
          {toast.message}
        </p>
      ))}
    </div>
  );
};

export default Toasts;
