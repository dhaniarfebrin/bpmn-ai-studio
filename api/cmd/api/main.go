// Command api serves the BPMN AI Studio cloud API.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"bpmnaistudio/api/internal/ai"
	"bpmnaistudio/api/internal/auth"
	"bpmnaistudio/api/internal/httpx"
	"bpmnaistudio/api/internal/store"
)

// firebaseJWKSURL is the signing-key set of Firebase Authentication ID tokens, used when AUTH_JWKS_URL is unset.
const firebaseJWKSURL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"

func main() {
	if err := run(); err != nil {
		slog.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func required(name string) (string, error) {
	v := os.Getenv(name)
	if v == "" {
		return "", errors.New(name + " is required")
	}
	return v, nil
}

func run() error {
	dbURL, err := required("DATABASE_URL")
	if err != nil {
		return err
	}
	cfg := auth.Config{}
	if cfg.Issuer, err = required("AUTH_ISSUER"); err != nil {
		return err
	}
	if cfg.Audience, err = required("AUTH_AUDIENCE"); err != nil {
		return err
	}
	if cfg.JWKSURL = os.Getenv("AUTH_JWKS_URL"); cfg.JWKSURL == "" {
		cfg.JWKSURL = firebaseJWKSURL
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	proxyHops := 0
	if v := os.Getenv("TRUSTED_PROXY_HOPS"); v != "" {
		if proxyHops, err = strconv.Atoi(v); err != nil || proxyHops < 0 {
			return errors.New("TRUSTED_PROXY_HOPS must be a non-negative integer")
		}
	}

	// Managed AI (slice 2). Without DEEPSEEK_API_KEY the routes answer 503 ai_unavailable.
	aiCfg := ai.Config{APIKey: os.Getenv("DEEPSEEK_API_KEY"), Enabled: os.Getenv("AI_ENABLED") != "false", MonthlyBudgetUSD: 30}
	if v := os.Getenv("AI_MONTHLY_BUDGET_USD"); v != "" {
		if aiCfg.MonthlyBudgetUSD, err = strconv.ParseFloat(v, 64); err != nil || aiCfg.MonthlyBudgetUSD < 0 {
			return errors.New("AI_MONTHLY_BUDGET_USD must be a non-negative number")
		}
	}

	if v := os.Getenv("AI_USER_DAILY_BUDGET_USD"); v != "" {
		if aiCfg.UserDailyBudgetUSD, err = strconv.ParseFloat(v, 64); err != nil || aiCfg.UserDailyBudgetUSD < 0 {
			return errors.New("AI_USER_DAILY_BUDGET_USD must be a non-negative number")
		}
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	st, err := store.Open(ctx, dbURL)
	if err != nil {
		return err
	}
	defer st.Close()
	if err := st.Migrate(ctx); err != nil {
		return err
	}

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           httpx.NewHandler(auth.New(cfg, nil), st, httpx.Config{CORSOrigin: os.Getenv("CORS_ORIGIN"), TrustedProxyHops: proxyHops, AI: ai.New(aiCfg, ai.NewPGStore(st.Pool()))}),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	slog.Info("listening", "addr", srv.Addr)

	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	slog.Info("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return srv.Shutdown(shutdownCtx)
}
