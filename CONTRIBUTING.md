# Contributing

Thanks for your interest in the pinnapi SDK!

## Bugs & feature requests

Open a GitHub issue with the language (`python` / `javascript`), the SDK
version, and a minimal reproduction. For API-side questions (data coverage,
plans, keys) email [info@pinnapi.com](mailto:info@pinnapi.com) instead — the
issue tracker is for the client libraries.

## Pull requests

- Keep the clients dependency-light: `requests` only (Python), zero deps (JS).
- Both test suites are offline (mocked transport) and must pass:

```bash
cd python      && python -m unittest discover -s tests -v
cd javascript  && node --test
```

- Match the existing code style; add a test for any behavior change.

## Releases

Releases are cut by the maintainers and published to
[PyPI](https://pypi.org/project/pinnapi/) and
[npm](https://www.npmjs.com/package/pinnapi). Version bumps follow semver.
