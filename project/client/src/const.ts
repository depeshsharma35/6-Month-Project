
type LoginHandler = () => void;

let loginHandler: LoginHandler | null = null;

export function registerLoginHandler(handler: LoginHandler) {
  loginHandler = handler;
}

export function startLogin() {
  if (loginHandler) {
    loginHandler();
  } else {
    console.error("Login dialog has not been initialized.");
  }
}
