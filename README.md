# pharos-lanes

Parallel-safety diagnostics for sponsored transactions on Pharos Atlantic testnet (chain 688689).

Pharos runs transactions in parallel and detects conflicts by contract + storage slot. Every slot a
sponsor's `willPay` writes joins the transaction's write set — so a sponsor policy can silently force
all its users into a single lane. **Lanes** shows, before you send anything, which slots `willPay`
touches for each sender, which are written vs read, and whether your senders' transactions can run
in parallel.

> Work in progress — Build Gasless on Pharos, Track 2 (preflight tool).

## Status
- [x] Access lists recovered from `willPay` for approved *and* declined senders
- [ ] CLI `check` command
- [ ] Read/write classification
- [ ] Conflict report
