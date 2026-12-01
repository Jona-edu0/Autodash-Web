import React from "react";
import ReactDOM from "react-dom/client";
import { AuthProvider } from "react-oidc-context";
import { WebStorageStateStore } from "oidc-client-ts";
import App from "./App";
import "./index.css";

const cognitoAuthConfig = {
  authority:
    "https://cognito-idp.us-east-2.amazonaws.com/us-east-2_wlI6Ir64m",
  client_id: "5fj5tpu85aellmsfk9su06gjtk",
  redirect_uri: "https://jona-edu0.github.io/Autodash-Web/",
  response_type: "code",
  scope: "openid email",
  userStore: new WebStorageStateStore({
    store: window.sessionStorage,
  }),
  automaticSilentRenew: false,
};

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AuthProvider
      {...cognitoAuthConfig}
      onSigninCallback={() => {
        window.history.replaceState(
          {},
          document.title,
          window.location.pathname
        );
      }}
    >
      <App />
    </AuthProvider>
  </React.StrictMode>
);