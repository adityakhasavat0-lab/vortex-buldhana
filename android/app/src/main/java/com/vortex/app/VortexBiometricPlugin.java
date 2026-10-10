package com.vortex.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;

import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.Executor;

@CapacitorPlugin(name = "VortexBiometric")
public class VortexBiometricPlugin extends Plugin {
    private static final String PREFERENCES = "vortex_biometric_settings";

    @PluginMethod
    public void isAvailable(PluginCall call) {
        int result = BiometricManager.from(getContext())
                .canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG);
        JSObject response = new JSObject();
        response.put("isAvailable", result == BiometricManager.BIOMETRIC_SUCCESS);
        call.resolve(response);
    }

    @PluginMethod
    public void isEnabled(PluginCall call) {
        String key = preferenceKey(call, "accountId");
        if (key == null) return;
        boolean enabled = preferences().getBoolean(key, false);
        JSObject response = new JSObject();
        response.put("enabled", enabled);
        call.resolve(response);
    }

    @PluginMethod
    public void setEnabled(PluginCall call) {
        String key = preferenceKey(call, "accountId");
        if (key == null) return;
        Boolean enabled = call.getBoolean("enabled");
        if (enabled == null) {
            call.reject("The biometric enabled state is required.");
            return;
        }
        preferences().edit().putBoolean(key, enabled).apply();
        call.resolve();
    }

    @PluginMethod
    public void verifyIdentity(PluginCall call) {
        if (!isBiometricAvailable()) {
            call.reject("A supported biometric is not enrolled on this device.");
            return;
        }
        Executor executor = ContextCompat.getMainExecutor(getContext());
        BiometricPrompt prompt = new BiometricPrompt(getActivity(), executor, new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                call.resolve();
            }

            @Override
            public void onAuthenticationError(int errorCode, CharSequence errorString) {
                call.reject(errorString.toString());
            }
        });
        BiometricPrompt.PromptInfo promptInfo = new BiometricPrompt.PromptInfo.Builder()
                .setTitle("Unlock Vortex")
                .setSubtitle("Verify your identity with your device biometric")
                .setNegativeButtonText("Cancel")
                .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                .build();
        prompt.authenticate(promptInfo);
    }

    private boolean isBiometricAvailable() {
        return BiometricManager.from(getContext())
                .canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }

    private String preferenceKey(PluginCall call, String parameter) {
        String accountId = call.getString(parameter);
        if (accountId == null || accountId.trim().isEmpty()) {
            call.reject("A Firebase account ID is required.");
            return null;
        }
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(accountId.getBytes(StandardCharsets.UTF_8));
            return "enabled_" + Base64.encodeToString(digest, Base64.URL_SAFE | Base64.NO_WRAP);
        } catch (Exception error) {
            call.reject("Could not prepare the local biometric setting.", error);
            return null;
        }
    }
}
