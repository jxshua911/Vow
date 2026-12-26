package com.getcapacitor.myapp;

import static org.junit.Assert.*;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import com.vow.app.MainActivity;

import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class ExampleInstrumentedTest {
    private static final String PACKAGE_NAME = "com.vow.app";

    @Test
    public void useAppContext() {
        Context appContext = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals(PACKAGE_NAME, appContext.getPackageName());
    }

    @Test
    public void launchIntentOpensVowMainActivity() throws Exception {
        Context targetContext = InstrumentationRegistry.getInstrumentation().getTargetContext();
        Intent launchIntent = targetContext.getPackageManager().getLaunchIntentForPackage(PACKAGE_NAME);
        assertNotNull("VOW must declare a launcher activity", launchIntent);
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

        Activity activity = InstrumentationRegistry.getInstrumentation().startActivitySync(launchIntent);
        try {
            assertNotNull(activity);
            assertTrue("Launcher must open VOW MainActivity", activity instanceof MainActivity);
            assertFalse("VOW MainActivity must remain active after launch", activity.isFinishing());
        } finally {
            activity.finish();
        }
    }

    @Test
    public void nativeOAuthDeepLinksResolveToVow() {
        Context targetContext = InstrumentationRegistry.getInstrumentation().getTargetContext();
        PackageManager packageManager = targetContext.getPackageManager();

        assertDeepLinkResolves(packageManager, "com.vow.app://callback");
        assertDeepLinkResolves(packageManager, "com.vow.app://calendar-callback");
    }

    @Test
    public void notificationMetadataAndPermissionsAreDeclared() throws Exception {
        Context targetContext = InstrumentationRegistry.getInstrumentation().getTargetContext();
        PackageManager packageManager = targetContext.getPackageManager();

        ApplicationInfo applicationInfo = packageManager.getApplicationInfo(
            PACKAGE_NAME,
            PackageManager.GET_META_DATA
        );
        Bundle metadata = applicationInfo.metaData;
        assertNotNull("Firebase notification metadata must exist", metadata);
        assertTrue(
            "VOW monochrome notification icon must be configured",
            metadata.getInt("com.google.firebase.messaging.default_notification_icon") != 0
        );
        assertEquals(
            "vow-reminders-sound-vibrate-v1",
            metadata.getString("com.google.firebase.messaging.default_notification_channel_id")
        );

        PackageInfo packageInfo = packageManager.getPackageInfo(
            PACKAGE_NAME,
            PackageManager.GET_PERMISSIONS
        );
        assertNotNull(packageInfo.requestedPermissions);
        assertTrue(containsPermission(packageInfo, "android.permission.POST_NOTIFICATIONS"));
        assertTrue(containsPermission(packageInfo, "android.permission.SCHEDULE_EXACT_ALARM"));
    }

    private static void assertDeepLinkResolves(PackageManager packageManager, String url) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        intent.addCategory(Intent.CATEGORY_DEFAULT);
        intent.addCategory(Intent.CATEGORY_BROWSABLE);
        intent.setPackage(PACKAGE_NAME);
        assertNotNull("VOW must resolve native OAuth deep link " + url,
            packageManager.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY));
    }

    private static boolean containsPermission(PackageInfo packageInfo, String permission) {
        if (packageInfo.requestedPermissions == null) return false;
        for (String requestedPermission : packageInfo.requestedPermissions) {
            if (permission.equals(requestedPermission)) return true;
        }
        return false;
    }
}
