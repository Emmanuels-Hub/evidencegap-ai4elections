# Thin wrappers over npm scripts (make is optional; on Windows use `npm run <target>`).
.PHONY: dev migrate seed-demo test lint typecheck eval e2e build
dev migrate seed-demo test lint typecheck eval e2e build:
	npm run $@
