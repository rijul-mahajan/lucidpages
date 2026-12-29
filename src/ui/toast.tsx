import { create } from "zustand";

interface ToastState {
  message: string;
  undo?: () => void;
}

const useToast = create<ToastState>(() => ({ message: "" }));
let timer: ReturnType<typeof setTimeout>;

export function toast(message: string, undo?: () => void) {
  clearTimeout(timer);
  useToast.setState({ message, undo });
  timer = setTimeout(() => useToast.setState({ message: "" }), undo ? 6000 : 2200);
}

export function Toaster() {
  const { message, undo } = useToast();
  return (
    <div role="status">
      {message && (
        <div className="toast" key={message}>
          {message}
          {undo && (
            <button
              type="button"
              onClick={() => {
                undo();
                useToast.setState({ message: "" });
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
