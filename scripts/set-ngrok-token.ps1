param([switch]$Console)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$secretDirectory = Join-Path $projectRoot 'private/runtime/ngrok-secret'
$secretFile = Join-Path $secretDirectory 'authtoken.dpapi'
New-Item -ItemType Directory -Force -Path $secretDirectory | Out-Null
$owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
$directoryInfo = [IO.DirectoryInfo]::new($secretDirectory)
$acl = $directoryInfo.GetAccessControl([Security.AccessControl.AccessControlSections]::Access)
$acl.SetAccessRuleProtection($true, $false)
foreach ($sid in @($owner, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'), [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))) {
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
}
$directoryInfo.SetAccessControl($acl)
function Save-ProtectedToken([Security.SecureString]$Token) {
    $pointer = [IntPtr]::Zero
    try {
        $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Token)
        $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
        if ($plain -notmatch '^[A-Za-z0-9_+./=-]{20,256}$') { throw 'Invalid key format' }
        $encrypted = ConvertFrom-SecureString -SecureString $Token
        $temporary = Join-Path $secretDirectory ('pending-' + [Guid]::NewGuid().ToString('N') + '.dpapi')
        [IO.File]::WriteAllText($temporary, $encrypted, [Text.UTF8Encoding]::new($false))
        if ([IO.File]::Exists($secretFile)) { [IO.File]::Replace($temporary, $secretFile, ($secretFile + '.previous')) }
        else { [IO.File]::Move($temporary, $secretFile) }
        [IO.File]::WriteAllText((Join-Path $secretDirectory 'setup-result.json'), '{"saved":true,"encrypted":true}', [Text.UTF8Encoding]::new($false))
    } finally {
        $plain = $null
        if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    }
}
if ($Console) {
    $token = Read-Host 'Paste only the ngrok authtoken (hidden)' -AsSecureString
    try { Save-ProtectedToken $token; Write-Host 'SiteFlow: key saved encrypted. No tunnel changed.' }
    finally { $token.Dispose() }
    exit
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form = [Windows.Forms.Form]::new()
$form.Text = 'SiteFlow - إضافة مفتاح ngrok'
$form.Size = [Drawing.Size]::new(540,245)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.RightToLeft = 'Yes'
$form.Font = [Drawing.Font]::new('Segoe UI',10)
$label = [Windows.Forms.Label]::new()
$label.Text = 'الصق مفتاح Your Authtoken فقط، ثم اضغط حفظ.'
$label.Location = [Drawing.Point]::new(20,18)
$label.Size = [Drawing.Size]::new(485,28)
$field = [Windows.Forms.TextBox]::new()
$field.UseSystemPasswordChar = $true
$field.MaxLength = 256
$field.ShortcutsEnabled = $true
$field.RightToLeft = 'No'
$field.Location = [Drawing.Point]::new(20,52)
$field.Size = [Drawing.Size]::new(485,30)
$save = [Windows.Forms.Button]::new()
$save.Text = 'حفظ المفتاح'
$save.Location = [Drawing.Point]::new(345,98)
$save.Size = [Drawing.Size]::new(160,38)
$cancel = [Windows.Forms.Button]::new()
$cancel.Text = 'إلغاء'
$cancel.Location = [Drawing.Point]::new(20,98)
$cancel.Size = [Drawing.Size]::new(110,38)
$cancel.DialogResult = 'Cancel'
$status = [Windows.Forms.Label]::new()
$status.Text = 'المفتاح مخفي، وهيتحفظ مشفرًا على الجهاز وخارج Git.'
$status.Location = [Drawing.Point]::new(20,150)
$status.Size = [Drawing.Size]::new(485,40)
$save.Add_Click({
    $token = [Security.SecureString]::new()
    try {
        foreach ($character in $field.Text.ToCharArray()) { $token.AppendChar($character) }
        $token.MakeReadOnly()
        Save-ProtectedToken $token
        $field.Clear()
        $form.DialogResult = 'OK'
        $form.Close()
    } catch {
        $status.Text = 'الحفظ ما تمش. انسخ المفتاح وحده من غير أمر ngrok، وحاول تاني.'
        $status.ForeColor = [Drawing.Color]::DarkRed
    } finally { $token.Dispose() }
})
$form.AcceptButton = $save
$form.CancelButton = $cancel
$form.Controls.AddRange(@($label,$field,$save,$cancel,$status))
$form.Add_Shown({ $form.Activate(); $field.Focus() })
$form.Add_FormClosed({ $field.Clear() })
[void]$form.ShowDialog()
$form.Dispose()
