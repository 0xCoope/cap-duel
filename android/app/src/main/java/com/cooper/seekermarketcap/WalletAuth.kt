package com.cooper.seekermarketcap

import android.util.Base64
import androidx.activity.ComponentActivity
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.lifecycle.lifecycleScope
import com.solanamobile.seekerconnect.DappIdentity
import com.solanamobile.seekerconnect.SeekerConnect
import com.solanamobile.seekerconnect.SeekerConnectConfig
import com.solanamobile.seekerconnect.SeekerConnectException
import com.solanamobile.seekerconnect.SeekerSignInPayload
import com.solanamobile.seekerconnect.android.MwaSeekerLink
import com.solanamobile.seekerconnect.compose.SeekerConnectDialogState
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.time.Instant
import javax.net.ssl.SSLException

data class WalletAuthState(
    val address: String? = null,
    val token: String? = null,
    val busy: Boolean = false,
    val error: String? = null,
    /** The saved session is still being read at launch: nothing to show yet, not even the sign-in screen. */
    val restoring: Boolean = false,
)

interface WalletAuthController {
    val state: StateFlow<WalletAuthState>
    /** The .skr name the wallet shared at sign-in (its account label), waiting to become the player's name. */
    val seekerName: MutableStateFlow<String?>
    fun connect()
    fun disconnect()
    fun invalidate()
    /**
     * Asks the wallet for the signed-in account's label without signing anything: the Seeker ID
     * ("name.skr") when the wallet shares it, null when it shares no .skr. Fails with a message.
     */
    suspend fun readSeekerName(address: String): Result<String?>
}

/** A wallet account label is used as a name only when it is a .skr domain. */
internal fun skrOf(label: String?): String? = label?.trim()?.lowercase()?.takeIf { it.endsWith(".skr") && it.length > 4 }

val LocalWalletAuth = staticCompositionLocalOf<WalletAuthController> { error("Missing WalletAuthController") }

internal class AndroidWalletAuth(private val host: ComponentActivity) : WalletAuthController {
    val dialogs = SeekerConnectDialogState()
    private val store = SessionStore(host)
    private val scope = host.lifecycleScope
    private val mutable = MutableStateFlow(WalletAuthState(busy = true, restoring = true))
    override val state = mutable.asStateFlow()
    override val seekerName = MutableStateFlow<String?>(null)

    // The SDK targets the certified wallet, then uses generic MWA on other Android devices.
    // Its MWA authorization is kept in memory; only the verified app session persists.
    private val client = SeekerConnect(
        SeekerConnectConfig(DappIdentity("Cap Duel", BuildConfig.AUTH_ORIGIN, "icon.png"), chain = "solana:devnet"),
        MwaSeekerLink(host.applicationContext), presenter = dialogs,
    )

    init {
        scope.launch {
            val session = withContext(Dispatchers.IO) { store.load() }
            mutable.value = WalletAuthState(session?.address, session?.token)
        }
    }

    override fun connect() {
        if (mutable.value.busy || mutable.value.token != null) return
        mutable.value = WalletAuthState(busy = true)
        scope.launch {
            try {
                val challenge = post("challenge", JSONObject())
                val input = challenge.getJSONObject("signInInput")
                val origin = URI(BuildConfig.AUTH_ORIGIN)
                require(input.getString("domain") == origin.authority && input.getString("uri").trimEnd('/') == BuildConfig.AUTH_ORIGIN) {
                    "Unexpected wallet sign-in origin"
                }
                val proof = client.signIn(host, SeekerSignInPayload(
                    domain = input.getString("domain"), statement = input.getString("statement"),
                    uri = input.getString("uri"), version = input.getString("version"),
                    chainId = input.getString("chainId"), nonce = input.getString("nonce"),
                    issuedAt = input.getString("issuedAt"), expirationTime = input.getString("expirationTime"),
                ))
                val response = post("verify", JSONObject().apply {
                    put("challengeId", challenge.getString("challengeId"))
                    put("address", proof.address)
                    put("signedMessage", Base64.encodeToString(proof.signedMessage, Base64.NO_WRAP))
                    put("signature", Base64.encodeToString(proof.signature, Base64.NO_WRAP))
                })
                val session = BackendSession(response.getString("token"), response.getString("address"),
                    Instant.parse(response.getString("expiresAt")))
                check(session.address == proof.address && session.token.isNotBlank() && session.expiresAt.isAfter(Instant.now()))
                withContext(Dispatchers.IO) { store.save(session) }
                // Seeker Wallet labels the account with its Seeker ID; the game makes it the player's name.
                seekerName.value = skrOf(client.authorization.value?.accounts?.firstOrNull { it.address == proof.address }?.label)
                mutable.value = WalletAuthState(session.address, session.token)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (e: Exception) {
                client.disconnect()
                mutable.value = WalletAuthState(error = when (e) {
                    is SeekerConnectException -> when (e.code) {
                        SeekerConnectException.Code.NO_WALLET_FOUND -> "No Seeker wallet found on this phone. Install a Solana wallet, then try again."
                        SeekerConnectException.Code.CANCELLED, SeekerConnectException.Code.REQUEST_DECLINED,
                        SeekerConnectException.Code.AUTHORIZATION_DECLINED -> "Sign-in canceled. You can try again."
                        else -> "Your wallet couldn’t complete sign-in. Open it and try again."
                    }
                    is AuthFailure -> if (e.status >= 500 || e.status == 429) "The game server is having trouble. Try again in a minute."
                        else "The server couldn’t verify your signature. Sign in again."
                    is SSLException -> "Couldn’t verify the secure connection to the game server."
                    is IOException -> if (BuildConfig.LOCAL_GATEWAY) {
                        "Can’t reach the game server. Connect to the same Wi-Fi as your Mac and sign in again."
                    } else "Can’t reach the game server. Check your connection and sign in again."
                    else -> "Couldn’t complete sign-in. Try again."
                })
            }
        }
    }

    override suspend fun readSeekerName(address: String): Result<String?> = try {
        val accounts = (client.authorization.value ?: client.connect(host)).accounts
        val account = accounts.firstOrNull { it.address == address }
        if (account == null) Result.failure(IllegalStateException("Your wallet is on another account. Switch to the one you play with."))
        else Result.success(skrOf(account.label))
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (e: Exception) {
        Result.failure(IllegalStateException(when ((e as? SeekerConnectException)?.code) {
            SeekerConnectException.Code.NO_WALLET_FOUND -> "No Seeker wallet found on this phone."
            SeekerConnectException.Code.CANCELLED, SeekerConnectException.Code.REQUEST_DECLINED,
            SeekerConnectException.Code.AUTHORIZATION_DECLINED -> "Canceled in the wallet. You can try again."
            else -> "Your wallet couldn’t share the name. Try again."
        }))
    }

    override fun disconnect() = clearSession(revoke = true)
    /** The server no longer knows this session (they last a month): back to sign-in, saying why. */
    override fun invalidate() = clearSession(revoke = false, note = "Your session expired. Sign in again to continue.")

    private fun clearSession(revoke: Boolean, note: String? = null) {
        val token = mutable.value.token ?: return
        mutable.value = WalletAuthState(busy = true)
        scope.launch {
            withContext(Dispatchers.IO) { store.clear() }
            // The widget and the reminder forget the player who left.
            PlayerSnapshot.clear(host.applicationContext)
            client.disconnect()
            mutable.value = WalletAuthState(error = note)
            if (revoke) {
                try { post("logout", JSONObject(), token) }
                catch (e: IOException) { /* Local sign-out must also work offline. */ }
            }
        }
    }

    private class AuthFailure(val status: Int) : IOException("Authentication request failed: $status")

    private suspend fun post(path: String, body: JSONObject, token: String? = null) = withContext(Dispatchers.IO) {
        val conn = URL("${BuildConfig.API_BASE_URL}/v1/auth/$path").openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 10000
            conn.readTimeout = 15000
            conn.instanceFollowRedirects = false
            conn.requestMethod = "POST"
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            conn.setRequestProperty("Accept", "application/json")
            if (token != null) conn.setRequestProperty(BuildConfig.SESSION_HEADER, "Bearer $token")
            conn.doOutput = true
            conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            if (conn.responseCode !in 200..299) throw AuthFailure(conn.responseCode)
            val raw = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            if (raw.isBlank()) JSONObject() else JSONObject(raw)
        } finally {
            conn.disconnect()
        }
    }
}
