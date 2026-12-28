import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../../lib/i18n";
import { useToast } from "../../components/Toast";
import { api } from "../../lib/api";

interface GithubConnectProps {
  onConnected?: (githubUser: { login: string; id: number }) => void;
}

export function GithubConnect({ onConnected }: GithubConnectProps = {}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const toast = useToast();

  useEffect(() => {
    // Check if already connected via stored key
    fetch("/api/github/repos", {
      credentials: "same-origin"
    })
      .then(res => res.json())
      .then(data => {
        if (data && data.keys && data.keys.length > 0) {
          setConnected(true);
          if (onConnected) {
            onConnected({ login: data.keys[0]?.label || "unknown", id: 0 });
          }
        }
      })
      .catch(() => {});
  }, [onConnected]);

  const connect = async () => {
    setConnecting(true);
    try {
      // Redirect to GitHub OAuth
      window.location.href = "/api/github/authorize";
    } catch (e) {
      toast(t("github.error"), "error");
    } finally {
      setConnecting(false);
    }
  };

  const handleCallback = async () => {
    // Poll for callback completion
    const check = setInterval(async () => {
      try {
        const res = await fetch("/api/github/callback", {
          credentials: "same-origin"
        });
        const data = await res.json();
        if (data?.success) {
          clearInterval(check);
          setConnected(true);
          toast(t("github.connected"), "success");
          navigate(-1); // go back
          if (onConnected) {
            onConnected({ login: data.githubUser?.login || "unknown", id: data.githubUser?.id || 0 });
          }
        }
      } catch (e) {
        // ignore, keep polling
      }
    }, 2000);

    // Clean up after 30 seconds
    setTimeout(() => clearInterval(check), 30000);
  };

  // Handle potential callback in URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("code") && params.get("state")) {
      handleCallback();
    }
  }, []);

  if (connected) {
    return (
      <div className="github-connected">
        <span>{t("github.connected_as", { user: "placeholder" })}</span>
        <button onClick={() => navigate("/app/projects")}>{t("common.go_to_projects")}</button>
      </div>
    );
  }

  return (
    <div className="github-connect-btn">
      {!connecting ? (
        <button
          className="btn primary github-btn"
          onClick={connect}
          disabled={connecting}
        >
          {connecting ? t("common.connecting") : t("github.connect")}
        </button>
      ) : (
        <div>{t("github.waiting_for_callback")}...</div>
      )}
    </div>
  );
}
