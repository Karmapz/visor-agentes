' Arranca el Visor sin ventana negra y abre su pantalla. Doble clic para usarlo.
' Se apaga solo unos segundos después de cerrar la ventana del Visor. Visor.cmd hace lo mismo pero deja ver la consola.
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
If sh.Run("cmd /c where node", 0, True) <> 0 Then
  MsgBox "Necesitas Node 20 o superior: https://nodejs.org", 48, "Visor"
  WScript.Quit 1
End If
extra = ""
For Each a In WScript.Arguments
  extra = extra & " """ & a & """"
Next
sh.Run "cmd /c node visor\servidor.mjs --abrir --solo-con-pagina" & extra, 0, False
