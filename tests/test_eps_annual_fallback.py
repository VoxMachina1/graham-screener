"""
Regression tests for SEC EDGAR annual_eps fallback (2026-12-02 282af1c incident).

DESIGN RULES:
  - Vanilla assert only -- no pytest dependency.
  - No network calls -- plain numeric inputs.

HOW TO RUN:
    python tests/test_eps_annual_fallback.py
"""
import os
import sys

os.environ.setdefault("FRED_API_KEY", "test")
os.environ.setdefault("FINNHUB_API_KEY", "test")

_REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from stock_screener import _resolve_annual_eps, compute_growth_5yr_cagr


def test_preserves_yfinance_when_present():
    yf_eps = [2.2, 2.48, 2.47, 3.05]
    sec_eps = {2020: 1.9, 2021: 2.2, 2022: 2.48, 2023: 2.47, 2024: 3.05}
    assert _resolve_annual_eps(yf_eps, sec_eps) == yf_eps


def test_falls_back_to_sec_5yr_when_yfinance_empty():
    sec_eps = {2016: 1.5, 2017: 1.6, 2018: 1.7, 2019: 1.9, 2020: 2.0, 2021: 2.2, 2022: 2.48, 2023: 2.47, 2024: 3.05}
    out = _resolve_annual_eps([], sec_eps, max_years=5)
    assert out == [2.0, 2.2, 2.48, 2.47, 3.05]
    cagr = compute_growth_5yr_cagr(out)
    assert cagr is not None and 10.0 <= cagr <= 12.5, f"Unexpected CAGR: {cagr}"


def test_falls_back_when_yfinance_has_only_one_point():
    sec_eps = {2021: 6.73, 2022: 7.78, 2023: 9.18, 2024: 9.26}
    out = _resolve_annual_eps([9.26], sec_eps)
    assert out == [6.73, 7.78, 9.18, 9.26]


def test_handles_both_empty():
    assert _resolve_annual_eps([], None) == []
    assert _resolve_annual_eps(None, {}) == []


if __name__ == "__main__":
    test_preserves_yfinance_when_present()
    test_falls_back_to_sec_5yr_when_yfinance_empty()
    test_falls_back_when_yfinance_has_only_one_point()
    test_handles_both_empty()
    print("test_eps_annual_fallback: ALL PASSED")
