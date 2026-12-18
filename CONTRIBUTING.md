# Contributing to V-Rush

Thanks for helping improve V-Rush. The source is public to read, but the project is
not open source: see [LICENSE](LICENSE). Contributions are welcome under the
agreement below.

## How to contribute

1. Open an issue first for anything larger than a small fix, so we can agree on the
   approach.
2. Fork the repository on GitHub and create a branch for your change.
3. Keep the change focused, and run the checks before opening a pull request:
   - Frontend: `cd frontend && npm run lint && npm test && npm run build`
   - Backend: `cd backend && python -m pytest`
4. Open a pull request that describes:
   - what the change does and why;
   - how to reproduce the problem (for bug fixes), with expected and actual behavior;
   - relevant operation parameters;
   - sample inputs, only when you are allowed to share them.

Do not commit credentials, `.env` files, private datasets, personal documents or
proprietary model weights.

## Contributor agreement

By submitting a contribution (code, documentation, designs or other material) to this
repository, for example through a pull request, you agree that:

1. You wrote the contribution yourself, or otherwise have the right to submit it.
2. You grant Mohamed ElBassat and Rokayya Aly a perpetual, worldwide, non-exclusive,
   royalty-free, irrevocable license to use, copy, modify, distribute, sublicense and
   relicense your contribution, as part of V-Rush or otherwise.
3. You keep the copyright in your contribution, but you will not withdraw this
   license.
4. Your contribution is provided "as is", without warranties.

If you cannot agree to these terms, please do not submit a contribution.

Questions: mohamed77bassat@gmail.com
