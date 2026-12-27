# Android release signing

The Android app is built from the `android/` directory (Capacitor wrapper around the web app).

## Where the signing key lives

- The keystore is **not** in this repository, and it must never be committed: this repo is public.
- The only copy we control is in Supabase Storage, in the **private** bucket `tapgrow-private` at
  `android/tapgrow-release.keystore`. It is not readable without the service-role key.
- The store password and the key password are in the user's vault, as their own items:
  - "TapGrow APK signing keystore - store password (key alias tapgrow)"
  - "TapGrow APK signing keystore - key password (key alias tapgrow)"
- Key alias: `tapgrow`. Format: PKCS12, RSA 2048, 30 year validity.
- Recorded fingerprint (sha256 of the keystore file): `21d3feff8d982e8d6f5f178184b6fae9dd076d2cef8e28474bb7bbf3d64330d2`.

## Building a signed release

1. Download the keystore from the private bucket to `android/tapgrow-release.keystore`.
2. Create `android/keystore.properties` (gitignored) next to it:

   ```
   storeFile=tapgrow-release.keystore
   storePassword=<store password from the vault>
   keyAlias=tapgrow
   keyPassword=<key password from the vault>
   ```

3. Build:

   ```
   cd android && ./gradlew assembleRelease
   ```

Without `keystore.properties` the release build comes out **unsigned** by design (that is what a
fresh clone or CI gets). Android will not install an update over an installed app unless it is
signed with the same key, so keep this keystore: losing it means every user has to uninstall and
reinstall.
