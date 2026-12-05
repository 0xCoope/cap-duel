package com.cooper.seekermarketcap

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.time.Instant
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal data class BackendSession(val token: String, val address: String, val expiresAt: Instant)

/** The bearer token is encrypted with a non-exportable Android Keystore key and excluded from backups. */
internal class SessionStore(context: Context) {
    private val file = AtomicFile(File(context.noBackupFilesDir, "cap-duel-session"))
    private val alias = "cap-duel.session.v1"
    private val transformation = "AES/GCM/NoPadding"

    private fun key(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keyStore.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    @Synchronized fun load(): BackendSession? {
        if (!file.baseFile.exists()) return null
        return try {
            val encrypted = file.readFully()
            val cipher = Cipher.getInstance(transformation)
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, encrypted, 0, 12))
            val json = JSONObject(String(cipher.doFinal(encrypted, 12, encrypted.size - 12), Charsets.UTF_8))
            val expires = Instant.parse(json.getString("expiresAt"))
            if (json.getString("origin") != BuildConfig.API_BASE_URL || !expires.isAfter(Instant.now())) {
                clear(); null
            } else BackendSession(json.getString("token"), json.getString("address"), expires)
        } catch (_: Exception) {
            clear(); null
        }
    }

    @Synchronized fun save(session: BackendSession) {
        val json = JSONObject().put("origin", BuildConfig.API_BASE_URL).put("token", session.token)
            .put("address", session.address).put("expiresAt", session.expiresAt.toString())
        val cipher = Cipher.getInstance(transformation)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val encrypted = cipher.iv + cipher.doFinal(json.toString().toByteArray(Charsets.UTF_8))
        val output = file.startWrite()
        try {
            output.write(encrypted)
            file.finishWrite(output)
        } catch (e: Exception) {
            file.failWrite(output)
            throw e
        }
    }

    @Synchronized fun clear() = file.delete()
}
