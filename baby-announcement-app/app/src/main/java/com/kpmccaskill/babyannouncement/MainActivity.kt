package com.kpmccaskill.babyannouncement

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import android.telephony.SmsManager
import android.widget.Button
import android.widget.EditText
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var messageInput: EditText
    private lateinit var contactsInput: EditText

    private var pendingMessage: String? = null
    private var pendingContacts: List<Pair<String, String>>? = null

    companion object {
        private const val PREFS_NAME = "baby_announcement_prefs"
        private const val KEY_MESSAGE = "message"
        private const val KEY_CONTACTS = "contacts"
        private const val SMS_PERMISSION_REQUEST_CODE = 1001
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        messageInput = findViewById(R.id.messageInput)
        contactsInput = findViewById(R.id.contactsInput)

        val prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
        messageInput.setText(prefs.getString(KEY_MESSAGE, ""))
        contactsInput.setText(prefs.getString(KEY_CONTACTS, ""))

        findViewById<Button>(R.id.sendButton).setOnClickListener {
            saveInputs()
            confirmAndSend()
        }
    }

    override fun onPause() {
        super.onPause()
        saveInputs()
    }

    private fun saveInputs() {
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit()
            .putString(KEY_MESSAGE, messageInput.text.toString())
            .putString(KEY_CONTACTS, contactsInput.text.toString())
            .apply()
    }

    private fun parseContacts(): List<Pair<String, String>> {
        return contactsInput.text.toString()
            .lines()
            .mapNotNull { line ->
                val trimmed = line.trim()
                if (trimmed.isEmpty()) return@mapNotNull null
                val parts = trimmed.split(",")
                val name = if (parts.size > 1) parts[0].trim() else "Contact"
                val phoneRaw = parts.last().trim()
                val phone = phoneRaw.filter { it.isDigit() || it == '+' }
                if (phone.isEmpty()) null else name to phone
            }
    }

    private fun confirmAndSend() {
        val message = messageInput.text.toString().trim()
        val contacts = parseContacts()

        if (message.isEmpty()) {
            Toast.makeText(this, "Write a message first", Toast.LENGTH_SHORT).show()
            return
        }
        if (contacts.isEmpty()) {
            Toast.makeText(this, "Add at least one contact", Toast.LENGTH_SHORT).show()
            return
        }

        AlertDialog.Builder(this)
            .setTitle("Send to ${contacts.size} contacts?")
            .setMessage(contacts.joinToString("\n") { it.first })
            .setPositiveButton("Send") { _, _ -> ensurePermissionAndSend(message, contacts) }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun ensurePermissionAndSend(message: String, contacts: List<Pair<String, String>>) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.SEND_SMS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            pendingMessage = message
            pendingContacts = contacts
            ActivityCompat.requestPermissions(
                this, arrayOf(Manifest.permission.SEND_SMS), SMS_PERMISSION_REQUEST_CODE
            )
            return
        }
        sendToAll(message, contacts)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int, permissions: Array<out String>, grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == SMS_PERMISSION_REQUEST_CODE) {
            val message = pendingMessage
            val contacts = pendingContacts
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
                && message != null && contacts != null
            ) {
                sendToAll(message, contacts)
            } else {
                Toast.makeText(this, "SMS permission is required to send texts", Toast.LENGTH_LONG).show()
            }
            pendingMessage = null
            pendingContacts = null
        }
    }

    private fun sendToAll(message: String, contacts: List<Pair<String, String>>) {
        val smsManager = SmsManager.getDefault()
        var successCount = 0
        val failedNames = mutableListOf<String>()

        for ((name, phone) in contacts) {
            try {
                val parts = smsManager.divideMessage(message)
                smsManager.sendMultipartTextMessage(phone, null, parts, null, null)
                successCount++
            } catch (e: Exception) {
                failedNames.add(name)
            }
        }

        val summary = if (failedNames.isEmpty()) {
            "Sent to all $successCount contacts!"
        } else {
            "Sent to $successCount contacts. Failed: ${failedNames.joinToString(", ")}"
        }
        Toast.makeText(this, summary, Toast.LENGTH_LONG).show()
    }
}
